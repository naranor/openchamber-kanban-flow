import {
  HostRequestError,
  type GenerateRequest,
  type GenerateResult,
  type GuestProject,
  type GuestProjectsSnapshot,
  type GuestSessionRecord,
  type GuestSessionsSnapshot,
  type HostClient,
  type JsonValue,
  type StartSessionRequest,
  type StartSessionResult,
} from '@openchamber/sdk';
import { createServiceApp, type ServiceApp } from '../../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../../src/service/prCompletionChecks.ts';
import {
  BOARD_COLUMNS,
  type BoardEvent,
  type BoardEventDraft,
  type BoardFilters,
  type BoardState,
  type CardComment,
  type ColumnId,
  stampEventSeqs,
  type TaskCard,
} from '../../src/domain/index.ts';
import type { ProjectsState } from '../../src/host/projects.ts';
import {
  deserializeBoardState,
  deserializeEventLog,
  EVENT_LOG_STORAGE_KEY,
  serializeEventLog,
} from '../../src/store/index.ts';
import type { BoardHandlers, SurfaceRenderer } from '../../src/ui/surfaceRenderer.ts';

export const NOW_ISO = '2026-12-04T00:00:00.000Z';

export function seedCard(
  id: string,
  columnId: ColumnId,
  title = id,
  comments?: readonly CardComment[],
  assigneeProjectId?: string,
  parentIds?: readonly string[],
  assigneeSessionId?: string,
): TaskCard {
  return {
    id,
    title,
    description: '',
    columnId,
    createdAtIso: NOW_ISO,
    updatedAtIso: NOW_ISO,
    ...(comments === undefined || comments.length === 0 ? {} : { comments }),
    ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
    ...(assigneeSessionId === undefined ? {} : { assigneeSessionId }),
    ...(parentIds === undefined || parentIds.length === 0 ? {} : { parentIds }),
    triageSpecified: true,
  };
}

export function boardOf(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

export function boardWithLabel(userLabel: string, ...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks, userLabel };
}

export function boardWithFilters(filters: BoardFilters, ...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks, filters };
}

export function counterDeps() {
  let counter = 0;
  return {
    newId: () => {
      counter += 1;
      return `id-${String(counter)}`;
    },
    nowIso: () => NOW_ISO,
  };
}

type GetStep = () => Promise<JsonValue | undefined>;
type SetStep = () => Promise<void>;
type DeleteStep = () => Promise<void>;
type OpenUrlStep = (url: string) => Promise<void>;
type StartSessionStep = (request: StartSessionRequest) => Promise<StartSessionResult>;
type OpenSessionStep = (sessionId: string) => Promise<void>;
type ServiceLastReplyStep = (sessionId: string) => Promise<string | null>;
type ServiceSendStep = (sessionId: string, prompt: string) => Promise<void>;
type ProjectsListener = (snapshot: GuestProjectsSnapshot) => void;
type OnProjectsStep = (listener: ProjectsListener) => Promise<() => void>;
type SessionsListener = (snapshot: GuestSessionsSnapshot) => void;
type ListSessionsStep = (projectId: string) => Promise<GuestSessionsSnapshot>;
type OnSessionsStep = (projectId: string, listener: SessionsListener) => Promise<() => void>;
type GenerateStep = (request: GenerateRequest) => Promise<GenerateResult>;

interface KeyedStep<T> {
  readonly key: string | undefined;
  readonly step: T;
}

export interface SharedServiceState {
  document?: string | undefined;
  idCounter: number;
}

export interface FakeHostOptions {
  readonly nowIso?: () => string;
  readonly newId?: () => string;
  readonly shared?: SharedServiceState;
}

function shiftMatching<T>(queue: KeyedStep<T>[], key: string): T | undefined {
  const head = queue[0];
  if (head === undefined || (head.key !== undefined && head.key !== key)) {
    return undefined;
  }
  queue.shift();
  return head.step;
}

function cloneEvent(event: BoardEvent): BoardEvent {
  if (event.kind === 'card.updated' && event.changedFields !== undefined) {
    return { ...event, changedFields: [...event.changedFields] };
  }
  return { ...event };
}

export interface FakeHost {
  host: HostClient;
  readonly store: Map<string, JsonValue>;
  readonly sets: Array<{ key: string; value: JsonValue }>;
  readonly getKeys: string[];
  readonly deletes: string[];
  readonly openedUrls: string[];
  readonly startSessionRequests: StartSessionRequest[];
  readonly openSessionIds: string[];
  readonly serviceRequests: Array<{ method: string; path: string; body?: string }>;
  readonly serviceSessionStarts: Array<{
    prompt: string;
    projectId: string;
    title: string;
    model?: string;
  }>;
  readonly serviceEvents: Array<{ topic: string; data: JsonValue }>;
  readonly projectsListeners: ProjectsListener[];
  readonly sessionsListeners: Array<{ projectId: string; listener: SessionsListener }>;
  readonly listSessionsCalls: string[];
  readonly onSessionsCalls: string[];
  readonly badgeCounts: Array<number | null>;
  readonly generateRequests: GenerateRequest[];
  readonly serviceLastReplyCalls: string[];
  readonly serviceSendCalls: Array<{ sessionId: string; prompt: string }>;
  setCalls: number;
  deleteCalls: number;
  startSessionCalls: number;
  openSessionCalls: number;
  unsubscribeCalls: number;
  nextGet(step: GetStep, key?: string): void;
  nextSet(step: SetStep, key?: string): void;
  nextDelete(step: DeleteStep, key?: string): void;
  nextOpenUrl(step: OpenUrlStep): void;
  nextStartSession(step: StartSessionStep): void;
  nextOpenSession(step: OpenSessionStep): void;
  nextServiceLastReply(step: ServiceLastReplyStep): void;
  nextServiceSend(step: ServiceSendStep): void;
  nextOnProjects(step: OnProjectsStep): void;
  nextListSessions(step: ListSessionsStep): void;
  nextOnSessions(step: OnSessionsStep): void;
  emitProjects(snapshot: GuestProjectsSnapshot): void;
  emitSessions(projectId: string, snapshot: GuestSessionsSnapshot): void;
  setSessions(projectId: string, sessions: readonly GuestSessionRecord[]): void;
  nextServiceRequest(step: () => Promise<{ status: number; body: string }>): void;
  nextGenerate(step: GenerateStep): void;
  emitServiceEvent(topic: string, data: JsonValue): void;
  serviceBoard(): BoardState | undefined;
  serviceEventsLog(): readonly BoardEvent[];
}

export function fakeHost(
  store: Map<string, JsonValue> = new Map(),
  projects: GuestProject[] = [],
  options: FakeHostOptions = {},
): FakeHost {
  const getSteps: KeyedStep<GetStep>[] = [];
  const setSteps: KeyedStep<SetStep>[] = [];
  const deleteSteps: KeyedStep<DeleteStep>[] = [];
  const openUrlSteps: OpenUrlStep[] = [];
  const startSessionSteps: StartSessionStep[] = [];
  const openSessionSteps: OpenSessionStep[] = [];
  const serviceLastReplySteps: ServiceLastReplyStep[] = [];
  const serviceSendSteps: ServiceSendStep[] = [];
  const projectsSteps: OnProjectsStep[] = [];
  const listSessionsSteps: ListSessionsStep[] = [];
  const onSessionsSteps: OnSessionsStep[] = [];
  const sessionsByProject = new Map<string, GuestSessionRecord[]>();
  const serviceRequestSteps: Array<() => Promise<{ status: number; body: string }>> = [];
  const generateSteps: GenerateStep[] = [];
  const serviceListeners: Array<(event: { topic: string; data: JsonValue }) => void> = [];
  const shared = options.shared ?? { document: undefined, idCounter: 0 };
  let service: ServiceApp;
  const nowIso = options.nowIso ?? (() => NOW_ISO);
  const newId =
    options.newId ??
    (() => {
      shared.idCounter += 1;
      return `id-${String(shared.idCounter)}`;
    });
  const readSharedDocument = () => shared.document;
  const writeSharedDocument = (content: string) => {
    shared.document = content;
  };
  let tempDocument: string | undefined;
  const fake: FakeHost = {
    host: undefined as unknown as HostClient,
    store,
    sets: [],
    getKeys: [],
    deletes: [],
    openedUrls: [],
    startSessionRequests: [],
    openSessionIds: [],
    serviceRequests: [],
    serviceSessionStarts: [],
    serviceEvents: [],
    projectsListeners: [],
    sessionsListeners: [],
    listSessionsCalls: [],
    onSessionsCalls: [],
    badgeCounts: [],
    generateRequests: [],
    serviceLastReplyCalls: [],
    serviceSendCalls: [],
    setCalls: 0,
    deleteCalls: 0,
    startSessionCalls: 0,
    openSessionCalls: 0,
    unsubscribeCalls: 0,
    nextGet: (step, key) => {
      getSteps.push({ key, step });
    },
    nextSet: (step, key) => {
      setSteps.push({ key, step });
    },
    nextDelete: (step, key) => {
      deleteSteps.push({ key, step });
    },
    nextOpenUrl: (step) => {
      openUrlSteps.push(step);
    },
    nextStartSession: (step) => {
      startSessionSteps.push(step);
    },
    nextOpenSession: (step) => {
      openSessionSteps.push(step);
    },
    nextServiceLastReply: (step) => {
      serviceLastReplySteps.push(step);
    },
    nextServiceSend: (step) => {
      serviceSendSteps.push(step);
    },
    nextOnProjects: (step) => {
      projectsSteps.push(step);
    },
    nextListSessions: (step) => {
      listSessionsSteps.push(step);
    },
    nextOnSessions: (step) => {
      onSessionsSteps.push(step);
    },
    nextServiceRequest: (step) => {
      serviceRequestSteps.push(step);
    },
    nextGenerate: (step) => {
      generateSteps.push(step);
    },
    emitProjects: (snapshot) => {
      for (const listener of [...fake.projectsListeners]) {
        listener(snapshot);
      }
    },
    emitSessions: (projectId, snapshot) => {
      for (const entry of [...fake.sessionsListeners]) {
        if (entry.projectId === projectId) {
          entry.listener(snapshot);
        }
      }
    },
    setSessions: (projectId, sessions) => {
      sessionsByProject.set(projectId, [...sessions]);
    },
    emitServiceEvent: (topic, data) => {
      const event = { topic, data };
      fake.serviceEvents.push(event);
      for (const listener of [...serviceListeners]) {
        listener(event);
      }
    },
    serviceBoard: () => {
      const raw = readSharedDocument();
      if (raw === undefined) {
        return undefined;
      }
      const parsed = JSON.parse(raw) as { boards?: Array<{ board: JsonValue }>; board?: JsonValue };
      return deserializeBoardState(parsed.boards?.[0]?.board ?? parsed.board);
    },
    serviceEventsLog: () => {
      const raw = readSharedDocument();
      if (raw === undefined) {
        return [];
      }
      const parsed = JSON.parse(raw) as {
        boards?: Array<{ events: JsonValue }>;
        events?: JsonValue;
      };
      return deserializeEventLog({ events: parsed.boards?.[0]?.events ?? parsed.events ?? [] });
    },
  };
  const storage = {
    get: async (key: string) => {
      fake.getKeys.push(key);
      const step = shiftMatching(getSteps, key);
      return step ? step() : store.get(key);
    },
    set: async (key: string, value: JsonValue) => {
      // Preference keys are UI-only; do not count them as board/events SoT writes.
      if (key !== 'kanban-flow.selected-board-slug' && key !== 'kanban-flow.unread-cursors') {
        fake.setCalls += 1;
      }
      const step = shiftMatching(setSteps, key);
      if (step) {
        await step();
      }
      store.set(key, value);
      fake.sets.push({ key, value });
    },
    delete: async (key: string) => {
      fake.deleteCalls += 1;
      const step = shiftMatching(deleteSteps, key);
      if (step) {
        await step();
      }
      store.delete(key);
      fake.deletes.push(key);
    },
    keys: async () => [],
  };
  const openUrl = async (url: string) => {
    fake.openedUrls.push(url);
    const step = openUrlSteps.shift();
    if (step) {
      await step(url);
    }
  };
  const onProjects = (listener: ProjectsListener): Promise<() => void> => {
    const step = projectsSteps.shift();
    if (step) {
      return step(listener);
    }
    fake.projectsListeners.push(listener);
    listener({ kind: 'projects', state: 'ready', projects });
    return Promise.resolve(() => {
      fake.unsubscribeCalls += 1;
      const index = fake.projectsListeners.indexOf(listener);
      if (index >= 0) {
        fake.projectsListeners.splice(index, 1);
      }
    });
  };
  const listProjects = async () => ({
    kind: 'projects' as const,
    state: 'ready' as const,
    projects,
  });
  const startSession = async (request: StartSessionRequest): Promise<StartSessionResult> => {
    fake.startSessionCalls += 1;
    fake.startSessionRequests.push(request);
    const step = startSessionSteps.shift();
    return step ? step(request) : { sessionId: 'ses-default', sent: 'sent', linked: true };
  };
  const openSession = async (sessionId: string): Promise<void> => {
    fake.openSessionCalls += 1;
    fake.openSessionIds.push(sessionId);
    const step = openSessionSteps.shift();
    if (step) {
      await step(sessionId);
    }
  };
  const listSessions = async (projectId: string): Promise<GuestSessionsSnapshot> => {
    fake.listSessionsCalls.push(projectId);
    const step = listSessionsSteps.shift();
    if (step) {
      return step(projectId);
    }
    return {
      kind: 'sessions',
      projectId,
      state: 'ready',
      coverage: [],
      sessions: sessionsByProject.get(projectId) ?? [],
    };
  };
  const onSessions = (projectId: string, listener: SessionsListener): Promise<() => void> => {
    fake.onSessionsCalls.push(projectId);
    const step = onSessionsSteps.shift();
    if (step) {
      return step(projectId, listener);
    }
    const entry = { projectId, listener };
    fake.sessionsListeners.push(entry);
    return Promise.resolve(() => {
      fake.unsubscribeCalls += 1;
      const index = fake.sessionsListeners.indexOf(entry);
      if (index >= 0) {
        fake.sessionsListeners.splice(index, 1);
      }
    });
  };
  const setBadge = async (count: number | null): Promise<void> => {
    fake.badgeCounts.push(count);
  };
  const serviceRequest = async (request: {
    method: 'GET' | 'POST';
    path: string;
    body?: string;
  }): Promise<{ status: number; body: string }> => {
    fake.serviceRequests.push(request);
    // Catalog publish is a side effect of project snapshots. It must not consume a scripted board step.
    const step = request.path === '/v1/project-catalog' ? undefined : serviceRequestSteps.shift();
    if (step) {
      return step();
    }
    const question = request.path.indexOf('?');
    const path = question === -1 ? request.path : request.path.slice(0, question);
    const query: Record<string, string | undefined> = {};
    if (question !== -1) {
      const params = new URLSearchParams(request.path.slice(question + 1));
      for (const [key, value] of params.entries()) {
        query[key] = value;
      }
    }
    const result = await service.handle({
      method: request.method,
      path,
      query,
      headers: { authorization: 'Bearer test-token' },
      ...(request.body === undefined ? {} : { body: JSON.parse(request.body) as JsonValue }),
    });
    return { status: result.status, body: JSON.stringify(result.body) };
  };
  service = createServiceApp({
    dataDir: 'fake-service',
    token: 'test-token',
    port: 0,
    nowIso,
    newId,
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    startServiceSession: async (input) => {
      fake.serviceSessionStarts.push(input);
      return {
        sessionId: `svc-ses-${String(fake.serviceSessionStarts.length)}`,
        directory: null,
      };
    },
    sessionControl: {
      lastReply: async (sessionId) => {
        fake.serviceLastReplyCalls.push(sessionId);
        const step = serviceLastReplySteps.shift();
        return step === undefined ? null : step(sessionId);
      },
      send: async (sessionId, prompt) => {
        fake.serviceSendCalls.push({ sessionId, prompt });
        const step = serviceSendSteps.shift();
        if (step !== undefined) {
          await step(sessionId, prompt);
        }
      },
      stop: async () => undefined,
    },
    emit: async (topic, data) => {
      const event = { topic, data };
      fake.serviceEvents.push(event);
      for (const listener of [...serviceListeners]) {
        listener(event);
      }
    },
    readFile: async (path) => (path.endsWith('.tmp') ? tempDocument : readSharedDocument()),
    writeFile: async (path, content, exclusive) => {
      if (path.endsWith('.tmp')) {
        tempDocument = content;
        return;
      }
      if (exclusive && readSharedDocument() !== undefined) {
        const error = new Error('exists') as Error & { code: string };
        error.code = 'EEXIST';
        throw error;
      }
      writeSharedDocument(content);
      const document = JSON.parse(content) as {
        boards?: Array<{ board: JsonValue; events: BoardEvent[] }>;
        board?: JsonValue;
        events?: BoardEvent[];
      };
      const first = document.boards?.[0];
      // Mirror into the store for eventsOf helpers without counting as guest storage writes.
      store.set('kanban-flow.board', first?.board ?? document.board ?? {});
      store.set(EVENT_LOG_STORAGE_KEY, serializeEventLog(first?.events ?? document.events ?? []));
    },
    renameFile: async (from) => {
      if (!from.endsWith('.tmp') || tempDocument === undefined) {
        throw new Error(`Missing file: ${from}`);
      }
      const content = tempDocument;
      tempDocument = undefined;
      writeSharedDocument(content);
      const document = JSON.parse(content) as {
        boards?: Array<{ board: JsonValue; events: BoardEvent[] }>;
        board?: JsonValue;
        events?: BoardEvent[];
      };
      const first = document.boards?.[0];
      store.set('kanban-flow.board', first?.board ?? document.board ?? {});
      store.set(EVENT_LOG_STORAGE_KEY, serializeEventLog(first?.events ?? document.events ?? []));
    },
  });
  const generate = async (request: GenerateRequest): Promise<GenerateResult> => {
    fake.generateRequests.push(request);
    const step = generateSteps.shift();
    if (step) {
      return step(request);
    }
    throw new HostRequestError('NO_MODEL', 'NO_MODEL');
  };
  fake.host = {
    storage,
    openUrl,
    onProjects,
    listProjects,
    startSession,
    openSession,
    listSessions,
    onSessions,
    setBadge,
    generate,
    serviceRequest,
    onServiceEvent: (listener: (event: { topic: string; data: JsonValue }) => void) => {
      serviceListeners.push(listener);
      return () => {
        const index = serviceListeners.indexOf(listener);
        if (index >= 0) {
          serviceListeners.splice(index, 1);
        }
      };
    },
    serviceStatus: async () => ({ status: 'ready' as const }),
  } as unknown as HostClient;
  return fake;
}

export interface RendererSpy {
  readonly renderer: SurfaceRenderer;
  readonly renders: BoardState[];
  readonly errors: string[];
  readonly projectStates: ProjectsState[];
  readonly eventLogs: Array<readonly BoardEvent[]>;
  clearCalls: number;
  readonly retries: Array<() => void>;
  handlers(): BoardHandlers;
}

// A renderer stand-in that hands the board handlers to the test and counts paints.
export function rendererSpy(): RendererSpy {
  const renders: BoardState[] = [];
  const errors: string[] = [];
  const projectStates: ProjectsState[] = [];
  const eventLogs: Array<readonly BoardEvent[]> = [];
  const retries: Array<() => void> = [];
  let captured: BoardHandlers | undefined;
  const spy: RendererSpy = {
    renderer: undefined as unknown as SurfaceRenderer,
    renders,
    errors,
    projectStates,
    eventLogs,
    clearCalls: 0,
    retries,
    handlers: () => {
      if (captured === undefined) {
        throw new Error('no board painted yet');
      }
      return captured;
    },
  };
  const renderer = {
    renderBoard: (state: BoardState, handlers: BoardHandlers) => {
      renders.push(state);
      captured = handlers;
    },
    renderError: (message: string, onRetry?: () => void) => {
      errors.push(message);
      if (onRetry !== undefined) {
        retries.push(onRetry);
      }
    },
    clear: () => {
      spy.clearCalls += 1;
    },
    setProjects: (state: ProjectsState) => {
      projectStates.push(state);
    },
    setEvents: (events: readonly BoardEvent[]) => {
      eventLogs.push(events.map(cloneEvent));
    },
    setSessionProjections: () => {
      // Live session projections are exercised in dedicated live-board tests.
    },
    setBoards: () => {
      // Preference/header wiring is exercised in dedicated multi-board UI tests.
    },
    showBoardLoading: () => {
      // The loading status is exercised on the real surface renderer.
    },
  } as unknown as SurfaceRenderer;
  (spy as { renderer: SurfaceRenderer }).renderer = renderer;
  return spy;
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function seedEvents(
  store: Map<string, JsonValue>,
  events: readonly BoardEventDraft[] | readonly BoardEvent[],
): void {
  const drafts: BoardEventDraft[] = events.map((event) => {
    if ('seq' in event) {
      const { seq: _seq, ...draft } = event;
      return draft as BoardEventDraft;
    }
    return event;
  });
  store.set(EVENT_LOG_STORAGE_KEY, serializeEventLog(stampEventSeqs(0, drafts)));
}

export function eventsOf(fake: FakeHost): readonly BoardEvent[] {
  return fake.serviceEventsLog();
}

export function applyBodies(fake: FakeHost): unknown[] {
  return fake.serviceRequests
    .filter((request) => request.method === 'POST' && request.path === '/v1/apply')
    .map((request) => (request.body === undefined ? undefined : JSON.parse(request.body)));
}
