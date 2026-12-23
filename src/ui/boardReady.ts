import {
  GUEST_ATTACH_TEXT_MAX,
  GUEST_ATTACH_TITLE_MAX,
  HostRequestError,
  type GuestSessionsSnapshot,
  type HostClient,
  type JsonValue,
} from '@openchamber/sdk';
import {
  type BoardEvent,
  type BoardState,
  buildSessionStartPromptWithPin,
  countUnreadTerminalMoves,
  hasLiveSession,
  maxEventSeq,
  resolveRootWorktree,
  validateCardReadyToStart,
  verifyReturnedWorktreeDirectory,
} from '../domain/index.ts';
import {
  buildDecomposeSystemPrompt,
  buildSpecifySystemPrompt,
  buildTriageUserPrompt,
  parseDecomposeModelText,
  parseSpecifyModelText,
  resolveProjectName,
} from '../domain/triageGuest.ts';
import { generateText } from '../host/generate.ts';
import { runGoalLoop } from './goalLoop.ts';
import { projectCatalogBody } from '../host/projectCatalogBody.ts';
import { type ProjectsState, subscribeHostProjects } from '../host/projects.ts';
import {
  buildCardSessionUrl,
  openHostSession,
  SESSION_PROVIDER_ID,
  type StartSessionInput,
  startHostSession,
  subscribeHostSessions,
  validateStartSessionInput,
} from '../host/sessions.ts';
import { deserializeBoardState, deserializeEventLog } from '../store/index.ts';
import type {
  BoardHandlers,
  BoardSummary,
  LiveSessionProjection,
  SurfaceRenderer,
} from './surfaceRenderer.ts';

interface ServiceDocument {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly archived: boolean;
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly notice?: string;
}

const SELECTED_BOARD_KEY = 'kanban-flow.selected-board-slug';
const UNREAD_CURSORS_KEY = 'kanban-flow.unread-cursors';

export type BoardReadyDeps = {
  readonly surface: 'panel' | 'page';
};

interface BoardWireCommand {
  readonly type: string;
  readonly input: Record<string, unknown>;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function parseUnreadCursors(raw: JsonValue | undefined): Record<string, number> {
  if (raw === undefined || typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [slug, value] of Object.entries(raw)) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      out[slug] = value;
    }
  }
  return out;
}

export function createBoardReady(
  renderer: SurfaceRenderer,
  deps: BoardReadyDeps,
): (host: HostClient) => Promise<void> {
  let current = 0;
  let latestHost: HostClient | undefined;
  let stopProjects: (() => void) | undefined;
  let stopServiceEvents: (() => void) | undefined;
  let latestProjects: ProjectsState = { status: 'loading', projects: [] };
  let currentEvents: readonly BoardEvent[] = [];
  let currentBoard: BoardState | undefined;
  let currentBoards: readonly BoardSummary[] = [];
  let selectedBoardSlug = 'default';
  let unreadClearedThisMount = false;
  const sessionStops = new Map<string, () => void>();
  const sessionSnapshots = new Map<string, GuestSessionsSnapshot>();
  // Lock duplicate Start attempts per host instance so host switches never inherit stale locks.
  const inFlightStarts = new WeakMap<HostClient, Set<string>>();
  // Commands of this surface run one at a time, so a create and an edit never overwrite each other.
  let tail: Promise<unknown> = Promise.resolve();
  const goalCatchUps = new Map<string, Promise<void>>();
  let selectionToken = 0;

  async function serviceRequest(
    host: HostClient,
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const result = await host.serviceRequest({
      method,
      path,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let payload: unknown;
    try {
      payload = JSON.parse(result.body) as unknown;
    } catch {
      payload = result.body;
    }
    if (result.status < 200 || result.status >= 300) {
      const message =
        typeof payload === 'object' &&
        payload !== null &&
        'error' in payload &&
        typeof payload.error === 'string'
          ? payload.error
          : `Service request failed: ${String(result.status)}`;
      throw new Error(message);
    }
    return payload;
  }

  function parseServiceDocument(payload: unknown): ServiceDocument {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('Invalid service document');
    }
    const raw = payload as {
      slug?: unknown;
      name?: unknown;
      description?: unknown;
      archived?: unknown;
      board?: unknown;
      events?: unknown;
    };
    if (!Array.isArray(raw.events)) {
      throw new Error('Invalid service document');
    }
    return {
      slug: typeof raw.slug === 'string' ? raw.slug : 'default',
      name: typeof raw.name === 'string' ? raw.name : 'Default',
      description: typeof raw.description === 'string' ? raw.description : '',
      archived: raw.archived === true,
      board: deserializeBoardState(raw.board as never),
      events: deserializeEventLog({ events: raw.events } as never),
      ...(typeof (raw as { notice?: unknown }).notice === 'string'
        ? { notice: (raw as { notice: string }).notice }
        : {}),
    };
  }

  async function loadServiceDocument(host: HostClient): Promise<ServiceDocument> {
    let boardsPayload: { boards?: readonly BoardSummary[] } = {};
    try {
      boardsPayload = (await serviceRequest(host, 'GET', '/v1/boards')) as {
        boards?: readonly BoardSummary[];
      };
    } catch (reason) {
      if (!(reason instanceof Error) || !reason.message.startsWith('Board document is missing')) {
        throw reason;
      }
    }
    const boards = Array.isArray(boardsPayload.boards) ? boardsPayload.boards : [];
    const stored = await host.storage.get(SELECTED_BOARD_KEY);
    const requested = typeof stored === 'string' ? stored.trim() : '';
    const selected =
      boards.find((board) => board.slug === requested && !board.archived)?.slug ??
      boards.find((board) => board.slug === 'default' && !board.archived)?.slug ??
      'default';
    if (stored !== selected) {
      await host.storage.set(SELECTED_BOARD_KEY, selected);
    }
    currentBoards = boards;
    selectedBoardSlug = selected;
    try {
      return parseServiceDocument(
        await serviceRequest(host, 'GET', `/v1/document?boardSlug=${encodeURIComponent(selected)}`),
      );
    } catch (reason) {
      if (!(reason instanceof Error) || !reason.message.startsWith('Board document is missing')) {
        throw reason;
      }
      const board = await host.storage.get('kanban-flow.board');
      const storedEvents = await host.storage.get('kanban-flow.events');
      await serviceRequest(host, 'POST', '/v1/migrate', {
        ...(board === undefined ? {} : { board }),
        events: storedEvents === undefined ? [] : storedEvents,
      });
      return parseServiceDocument(
        await serviceRequest(host, 'GET', `/v1/document?boardSlug=${encodeURIComponent(selected)}`),
      );
    }
  }

  function commandEventChanged(events: readonly BoardEvent[]): boolean {
    if (events.length !== currentEvents.length) {
      return true;
    }
    return events.some(
      (event, index) => JSON.stringify(event) !== JSON.stringify(currentEvents[index]),
    );
  }

  function runningProjectIds(board: BoardState): string[] {
    const ids = new Set<string>();
    for (const card of board.tasks) {
      if (
        hasLiveSession(card) &&
        card.assigneeProjectId !== undefined &&
        card.assigneeProjectId.trim() !== '' &&
        card.assigneeSessionId !== undefined &&
        card.assigneeSessionId.trim() !== ''
      ) {
        ids.add(card.assigneeProjectId);
      }
    }
    return [...ids];
  }

  function buildSessionProjections(board: BoardState): Record<string, LiveSessionProjection> {
    const projections: Record<string, LiveSessionProjection> = {};
    for (const card of board.tasks) {
      if (
        !hasLiveSession(card) ||
        card.assigneeProjectId === undefined ||
        card.assigneeProjectId.trim() === '' ||
        card.assigneeSessionId === undefined ||
        card.assigneeSessionId.trim() === ''
      ) {
        continue;
      }
      const snapshot = sessionSnapshots.get(card.assigneeProjectId);
      if (snapshot === undefined) {
        projections[card.id] = { status: 'loading' };
        continue;
      }
      if (snapshot.state !== 'ready') {
        projections[card.id] = { status: 'loading' };
        continue;
      }
      const match = snapshot.sessions.find(
        (session) =>
          session.id === card.assigneeSessionId && session.projectId === card.assigneeProjectId,
      );
      if (match === undefined) {
        projections[card.id] = { status: 'unavailable' };
        continue;
      }
      projections[card.id] = {
        status: 'ready',
        activity: match.activity,
        outcome: match.outcome,
      };
    }
    return projections;
  }

  function publishSessionProjections(board: BoardState): void {
    renderer.setSessionProjections(buildSessionProjections(board));
  }

  function stopAllSessionSubscriptions(): void {
    for (const stop of sessionStops.values()) {
      stop();
    }
    sessionStops.clear();
    sessionSnapshots.clear();
    renderer.setSessionProjections({});
  }

  async function resyncSessionSubscriptions(host: HostClient, board: BoardState): Promise<void> {
    const needed = new Set(runningProjectIds(board));
    for (const [projectId, stop] of [...sessionStops.entries()]) {
      if (!needed.has(projectId)) {
        stop();
        sessionStops.delete(projectId);
        sessionSnapshots.delete(projectId);
      }
    }
    publishSessionProjections(board);
    for (const projectId of needed) {
      if (sessionStops.has(projectId) || host !== latestHost) {
        continue;
      }
      const stop = await subscribeHostSessions(host, projectId, (snapshot) => {
        if (host !== latestHost) {
          return;
        }
        sessionSnapshots.set(projectId, snapshot);
        if (currentBoard !== undefined) {
          publishSessionProjections(currentBoard);
          const session = currentBoard.tasks.find(
            (card) =>
              card.assigneeProjectId === projectId &&
              card.assigneeSessionId !== undefined &&
              snapshot.state === 'ready' &&
              snapshot.sessions.some(
                (candidate) =>
                  candidate.id === card.assigneeSessionId &&
                  candidate.projectId === card.assigneeProjectId &&
                  candidate.activity === 'idle',
              ),
          );
          if (session !== undefined) {
            void runGoalCatchUp(host, currentBoard, selectionToken, session.id);
          }
        }
      });
      if (host !== latestHost) {
        stop();
        return;
      }
      sessionStops.set(projectId, stop);
    }
  }

  async function persistUnreadCursors(
    host: HostClient,
    cursors: Record<string, number>,
  ): Promise<void> {
    await host.storage.set(UNREAD_CURSORS_KEY, cursors);
  }

  async function fetchActiveBoardDocuments(
    host: HostClient,
  ): Promise<Array<{ slug: string; events: readonly BoardEvent[] }>> {
    const boardsPayload = (await serviceRequest(host, 'GET', '/v1/boards')) as {
      boards?: readonly BoardSummary[];
    };
    const boards = Array.isArray(boardsPayload.boards) ? boardsPayload.boards : [];
    const active = boards.filter((board) => board.archived !== true);
    const documents: Array<{ slug: string; events: readonly BoardEvent[] }> = [];
    for (const board of active) {
      const document = parseServiceDocument(
        await serviceRequest(
          host,
          'GET',
          `/v1/document?boardSlug=${encodeURIComponent(board.slug)}`,
        ),
      );
      documents.push({ slug: board.slug, events: document.events });
    }
    return documents;
  }

  async function recomputePanelBadge(host: HostClient): Promise<void> {
    if (deps.surface !== 'panel' || host !== latestHost) {
      return;
    }
    const cursors = parseUnreadCursors(await host.storage.get(UNREAD_CURSORS_KEY));
    const documents = await fetchActiveBoardDocuments(host);
    if (host !== latestHost) {
      return;
    }
    let unread = 0;
    for (const document of documents) {
      unread += countUnreadTerminalMoves(document.events, cursors[document.slug] ?? 0);
    }
    await host.setBadge(unread > 0 ? unread : null);
  }

  async function clearUnreadOnce(host: HostClient): Promise<void> {
    if (deps.surface !== 'panel' || unreadClearedThisMount || host !== latestHost) {
      return;
    }
    const boardsPayload = (await serviceRequest(host, 'GET', '/v1/boards')) as {
      boards?: readonly BoardSummary[];
    };
    const boards = Array.isArray(boardsPayload.boards) ? boardsPayload.boards : [];
    const active = boards.filter((board) => board.archived !== true);
    const cursors = parseUnreadCursors(await host.storage.get(UNREAD_CURSORS_KEY));
    const next = { ...cursors };
    for (const board of active) {
      try {
        const document = parseServiceDocument(
          await serviceRequest(
            host,
            'GET',
            `/v1/document?boardSlug=${encodeURIComponent(board.slug)}`,
          ),
        );
        next[board.slug] = maxEventSeq(document.events);
      } catch (reason) {
        const message = messageOf(reason);
        if (message === `Board not found: ${board.slug}`) {
          continue;
        }
        return;
      }
    }
    if (host !== latestHost) {
      return;
    }
    await persistUnreadCursors(host, next);
    await host.setBadge(null);
    unreadClearedThisMount = true;
  }

  async function afterSelectedBoardPaint(
    host: HostClient,
    board: BoardState,
    options?: {
      readonly advanceCursorSlug?: string;
      readonly advancedEvents?: readonly BoardEvent[];
      readonly runGoalCatchUp?: boolean;
    },
  ): Promise<void> {
    currentBoard = board;
    await resyncSessionSubscriptions(host, board);
    if (options?.runGoalCatchUp === true) {
      await runGoalCatchUp(host, board, selectionToken);
    }
    if (deps.surface !== 'panel' || host !== latestHost) {
      return;
    }
    if (options?.advanceCursorSlug !== undefined) {
      const cursors = parseUnreadCursors(await host.storage.get(UNREAD_CURSORS_KEY));
      cursors[options.advanceCursorSlug] = maxEventSeq(options.advancedEvents ?? []);
      await persistUnreadCursors(host, cursors);
    }
    if (!unreadClearedThisMount) {
      await clearUnreadOnce(host);
    }
    await recomputePanelBadge(host);
  }

  function applyAndSave(
    toCommand: () => BoardWireCommand,
    expectedHost?: HostClient,
    expectedSelectionToken?: number,
  ): Promise<BoardState> {
    const run = tail.then(async () => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      if (expectedHost !== undefined && host !== expectedHost) {
        throw new Error('Host changed during session start');
      }
      if (expectedSelectionToken !== undefined && expectedSelectionToken !== selectionToken) {
        throw new Error('Board selection changed during goal judge');
      }
      const payload = (await serviceRequest(host, 'POST', '/v1/apply', {
        boardSlug: selectedBoardSlug,
        command: toCommand(),
      })) as unknown;
      const outcome = parseServiceDocument(payload);
      if (host === latestHost) {
        current += 1;
        if (commandEventChanged(outcome.events)) {
          currentEvents = outcome.events;
          renderer.setEvents(outcome.events);
        }
        currentBoard = outcome.board;
        if (deps.surface === 'panel') {
          await afterSelectedBoardPaint(host, outcome.board, {
            advanceCursorSlug: selectedBoardSlug,
            advancedEvents: outcome.events,
          });
        } else {
          await resyncSessionSubscriptions(host, outcome.board);
        }
      }
      return outcome.board;
    });
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  const handlers: BoardHandlers = {
    onCreateCard: (columnId, title) =>
      applyAndSave(() => ({
        type: 'createCard',
        input: { title, columnId },
      })),
    onUpdateCard: (cardId, input) =>
      applyAndSave(() => ({
        type: 'updateCard',
        input: {
          id: cardId,
          title: input.title,
          description: input.description,
          priorityText: input.priorityText,
          ...('tenant' in input ? { tenant: input.tenant } : {}),
          ...('skills' in input ? { skills: input.skills } : {}),
          ...('model' in input ? { model: input.model } : {}),
          ...('modelProvider' in input ? { modelProvider: input.modelProvider } : {}),
          ...('goal' in input ? { goal: input.goal } : {}),
          ...('goalMoveLimit' in input ? { goalMoveLimit: input.goalMoveLimit } : {}),
          ...('prCompletionContract' in input
            ? { prCompletionContract: input.prCompletionContract }
            : {}),
        },
      })),
    onMoveCard: (cardId, columnId) =>
      applyAndSave(() => ({
        type: 'moveCard',
        input: { id: cardId, columnId },
      })),
    onCompleteCard: (cardId, summary, handoff) =>
      applyAndSave(() => ({
        type: 'completeCard',
        input: {
          id: cardId,
          summary,
          ...(handoff === undefined ? {} : { handoff }),
        },
      })),
    onRequestReview: (cardId, summary) =>
      applyAndSave(() => ({
        type: 'requestReview',
        input: { id: cardId, summary },
      })),
    onApproveReview: (cardId, summary) =>
      applyAndSave(() => ({
        type: 'approveReview',
        input: {
          id: cardId,
          ...(summary === undefined ? {} : { summary }),
        },
      })),
    onRejectReview: (cardId, columnId, reason) =>
      applyAndSave(() => ({
        type: 'rejectReview',
        input: { id: cardId, columnId, reason },
      })),
    onBlockCard: (cardId, reason, blockType) =>
      applyAndSave(() => ({
        type: 'blockCard',
        input: { id: cardId, reason, blockType },
      })),
    onUnblockCard: (cardId) =>
      applyAndSave(() => ({
        type: 'unblockCard',
        input: { id: cardId },
      })),
    onAddComment: (cardId, text) =>
      applyAndSave(() => ({
        type: 'addComment',
        input: { id: cardId, text },
      })),
    onEnsureHotspotFileCard: (path) => {
      const run = tail.then(async () => {
        const host = latestHost;
        if (host === undefined) {
          throw new Error('Host is not ready');
        }
        const payload = (await serviceRequest(host, 'POST', '/v1/apply', {
          boardSlug: selectedBoardSlug,
          command: { type: 'ensureHotspotFileCard', input: { path } },
        })) as Record<string, unknown>;
        const cardId = typeof payload.cardId === 'string' ? payload.cardId : undefined;
        if (cardId === undefined) {
          throw new Error('Missing card id from hotspot apply');
        }
        const outcome = parseServiceDocument(payload);
        if (host === latestHost) {
          current += 1;
          if (commandEventChanged(outcome.events)) {
            currentEvents = outcome.events;
            renderer.setEvents(outcome.events);
          }
          currentBoard = outcome.board;
          if (deps.surface === 'panel') {
            await afterSelectedBoardPaint(host, outcome.board, {
              advanceCursorSlug: selectedBoardSlug,
              advancedEvents: outcome.events,
            });
          } else {
            await resyncSessionSubscriptions(host, outcome.board);
          }
        }
        return { board: outcome.board, cardId };
      });
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    onSetUserLabel: (label) =>
      applyAndSave(() => ({
        type: 'setUserLabel',
        input: { label },
      })),
    onSetCardAssignee: (cardId, projectId) =>
      applyAndSave(() => ({
        type: 'setCardAssignee',
        input: { id: cardId, projectId },
      })),
    onClearCardAssignee: (cardId) =>
      applyAndSave(() => ({
        type: 'clearCardAssignee',
        input: { id: cardId },
      })),
    onLinkCardParent: (childId, parentId) =>
      applyAndSave(() => ({
        type: 'linkCardParent',
        input: { childId, parentId },
      })),
    onUnlinkCardParent: (childId, parentId) =>
      applyAndSave(() => ({
        type: 'unlinkCardParent',
        input: { childId, parentId },
      })),
    onSetBoardFilters: (input) =>
      applyAndSave(() => ({
        type: 'setBoardFilters',
        input: { ...input },
      })),
    onStartCardSession: async (cardId) => {
      let acquired = false;
      let acquiredHost: HostClient | undefined;
      const preflight = tail.then(async () => {
        const host = latestHost;
        if (host === undefined) {
          throw new Error('Host is not ready');
        }
        let hostSet = inFlightStarts.get(host);
        if (hostSet?.has(cardId)) {
          throw new Error(`Session start already in progress for card: ${cardId}`);
        }
        const { board } = await loadServiceDocument(host);
        if (host !== latestHost) {
          throw new Error('Host changed during operation');
        }
        const card = validateCardReadyToStart(board, cardId);
        if (!latestProjects.projects.some((project) => project.id === card.assigneeProjectId)) {
          if (latestProjects.status === 'loading') {
            throw new Error('Projects are still loading');
          }
          if (latestProjects.status === 'error') {
            throw new Error(latestProjects.message);
          }
          throw new Error(`Assigned project is unavailable: ${card.assigneeProjectId}`);
        }
        const prompt = buildSessionStartPromptWithPin(board, card, selectedBoardSlug);
        const worktree = resolveRootWorktree(board, card.id);
        const pinned = card.skills !== undefined || card.model !== undefined || worktree.required;
        if (!pinned) {
          const input: StartSessionInput = {
            providerId: SESSION_PROVIDER_ID,
            id: card.id,
            title: card.title,
            url: buildCardSessionUrl(card.id),
            text: prompt,
            projectId: card.assigneeProjectId,
          };
          validateStartSessionInput(input);
          if (hostSet === undefined) {
            hostSet = new Set();
            inFlightStarts.set(host, hostSet);
          }
          hostSet.add(cardId);
          acquired = true;
          acquiredHost = host;
          return { host, projectId: card.assigneeProjectId, pinned: false as const, input };
        }
        const title = card.title.trim();
        if (title.length === 0) {
          throw new Error('Card title is required to start session');
        }
        if (title.length > GUEST_ATTACH_TITLE_MAX) {
          throw new Error(
            `Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)`,
          );
        }
        if (prompt.trim().length === 0) {
          throw new Error('Prompt text is required');
        }
        if (prompt.length > GUEST_ATTACH_TEXT_MAX) {
          throw new Error(
            `Prompt exceeds OpenChamber limit (${prompt.length} / ${GUEST_ATTACH_TEXT_MAX} chars)`,
          );
        }
        if (hostSet === undefined) {
          hostSet = new Set();
          inFlightStarts.set(host, hostSet);
        }
        hostSet.add(cardId);
        acquired = true;
        acquiredHost = host;
        return { host, projectId: card.assigneeProjectId, pinned: true as const };
      });
      tail = preflight.then(
        () => undefined,
        () => undefined,
      );
      const prepared = await preflight;
      const { host, projectId } = prepared;
      try {
        let sessionId: string;
        let warning: string | undefined;
        let directory: string | null | undefined;
        let worktree: { readonly directory: string; readonly branch: string } | undefined;
        if (prepared.pinned) {
          const payload = (await serviceRequest(host, 'POST', '/v1/session/start', {
            boardSlug: selectedBoardSlug,
            cardId,
          })) as { readonly sessionId?: unknown; readonly directory?: unknown };
          if (typeof payload.sessionId !== 'string' || payload.sessionId.trim() === '') {
            throw new Error('Host returned an empty session id');
          }
          sessionId = payload.sessionId;
          directory = typeof payload.directory === 'string' ? payload.directory : null;
        } else {
          const started = await startHostSession(host, prepared.input);
          sessionId = started.sessionId;
          warning = started.warning;
          worktree = started.worktree;
          directory = started.worktree?.directory;
        }
        const orphanMessage = (reason: unknown): Error => {
          const wtPart =
            worktree !== undefined
              ? ` at ${worktree.directory}${
                  worktree.branch.trim() === '' ? '' : ` (branch ${worktree.branch})`
                }`
              : directory !== undefined && directory !== null && directory !== ''
                ? ` at ${directory}`
                : '';
          return new Error(
            `Session ${sessionId}${wtPart} was created on host, but saving the card failed: ${messageOf(reason)}`,
          );
        };
        try {
          const current = (await loadServiceDocument(host)).board;
          verifyReturnedWorktreeDirectory(
            current,
            cardId,
            directory === undefined ? null : directory,
          );
        } catch (reason) {
          throw orphanMessage(reason);
        }
        let board: BoardState;
        try {
          board = await applyAndSave(
            () => ({
              type: 'startCardSession',
              input: {
                id: cardId,
                projectId,
                sessionId,
                ...(directory === undefined || directory === null || directory === ''
                  ? {}
                  : { directory }),
              },
            }),
            host,
          );
        } catch (reason) {
          throw orphanMessage(reason);
        }
        return {
          board,
          ...(warning === undefined ? {} : { warning }),
        };
      } finally {
        if (acquired && acquiredHost !== undefined) {
          inFlightStarts.get(acquiredHost)?.delete(cardId);
        }
      }
    },
    onOpenCardSession: async (cardId) => {
      const read = tail.then(async () => {
        const host = latestHost;
        if (host === undefined) {
          throw new Error('Host is not ready');
        }
        const { board } = await loadServiceDocument(host);
        if (host !== latestHost) {
          throw new Error('Host changed during operation');
        }
        const card = board.tasks.find((task) => task.id === cardId);
        if (card === undefined) {
          throw new Error(`Card not found: ${cardId}`);
        }
        if (card.assigneeSessionId === undefined) {
          throw new Error(`Card has no session: ${cardId}`);
        }
        return { host, sessionId: card.assigneeSessionId };
      });
      tail = read.then(
        () => undefined,
        () => undefined,
      );
      const { host, sessionId } = await read;
      await openHostSession(host, sessionId);
    },
    onOpenUrl: async (url) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      await host.openUrl(url);
    },
    onSetBoardDispatcherSettings: async (input) => {
      await applyAndSave(() => ({
        type: 'setBoardDispatcherSettings',
        input: {
          maxConcurrentRunning: input.maxConcurrentRunning,
          maxConcurrentRunningPerProject: input.maxConcurrentRunningPerProject,
          dispatchFailureLimit: input.dispatchFailureLimit,
          waitingInputPollSeconds: input.waitingInputPollSeconds,
          idleTicksBeforeReview: input.idleTicksBeforeReview,
          hostCallTimeoutMs: input.hostCallTimeoutMs,
          nudgeMaxAttempts: input.nudgeMaxAttempts,
          defaultProjectId: input.defaultProjectId,
          reviewPolicy: input.reviewPolicy,
          agentAskPolicy: input.agentAskPolicy,
          agentPermissionDecision: input.agentPermissionDecision,
          agentQuestionMessage: input.agentQuestionMessage,
        },
      }));
      return applyAndSave(() => ({
        type: 'setMaxAttachmentBytes',
        input: { maxAttachmentBytes: input.maxAttachmentBytes },
      }));
    },
    onApplyAutonomyProfile: () =>
      applyAndSave(() => ({
        type: 'applyAutonomyProfile',
        input: {},
      })),
    onSetCardSchedule: (cardId, scheduledAtIso) =>
      applyAndSave(() => ({
        type: 'setCardSchedule',
        input: { id: cardId, scheduledAtIso },
      })),
    onDeleteCard: (cardId) =>
      applyAndSave(() => ({
        type: 'deleteCard',
        input: { id: cardId },
      })),
    onDeleteCards: (cardIds) =>
      applyAndSave(() => ({
        type: 'deleteCards',
        input: { ids: [...cardIds] },
      })),
    onRemoveCardAttachment: (cardId, attachmentId) =>
      applyAndSave(() => ({
        type: 'removeCardAttachment',
        input: { id: cardId, attachmentId },
      })),
    onDownloadCardAttachment: async (cardId, attachmentId) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      const path =
        `/v1/attachments/${encodeURIComponent(attachmentId)}` +
        `?boardSlug=${encodeURIComponent(selectedBoardSlug)}` +
        `&cardId=${encodeURIComponent(cardId)}`;
      const payload = (await serviceRequest(host, 'GET', path)) as {
        name?: unknown;
        byteLength?: unknown;
        absolutePath?: unknown;
        contentBase64?: unknown;
      };
      if (
        typeof payload.name !== 'string' ||
        typeof payload.byteLength !== 'number' ||
        typeof payload.contentBase64 !== 'string'
      ) {
        throw new Error('Invalid attachment download payload');
      }
      const absolutePath =
        typeof payload.absolutePath === 'string' ? payload.absolutePath : undefined;
      let bytes: Uint8Array;
      try {
        const binary = atob(payload.contentBase64);
        bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
      } catch {
        throw new Error('Invalid contentBase64');
      }
      if (bytes.byteLength !== payload.byteLength) {
        const suffix = absolutePath === undefined ? '' : ` (${absolutePath})`;
        throw new Error(`Attachment download length mismatch${suffix}`);
      }
      const blob = new Blob([Uint8Array.from(bytes)], { type: 'application/octet-stream' });
      const objectUrl = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = payload.name;
        anchor.rel = 'noopener';
        anchor.click();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    },
    onAttachCardFile: async (cardId, input) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      const payload = (await serviceRequest(host, 'POST', '/v1/attachments', {
        boardSlug: selectedBoardSlug,
        cardId,
        name: input.name,
        contentBase64: input.contentBase64,
      })) as { board?: unknown; events?: unknown; error?: string };
      if (typeof payload.error === 'string') {
        throw new Error(payload.error);
      }
      const document = parseServiceDocument(payload);
      currentBoard = document.board;
      currentEvents = document.events;
      return document.board;
    },
    onTriageSpecify: async (cardId) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      const board = currentBoard ?? (await loadServiceDocument(host)).board;
      const card = board.tasks.find((task) => task.id === cardId);
      if (card === undefined) {
        throw new Error(`Card not found: ${cardId}`);
      }
      try {
        const generated = await generateText(host, {
          prompt: buildTriageUserPrompt(card),
          system: buildSpecifySystemPrompt(card),
        });
        const parsed = parseSpecifyModelText(generated.text);
        await applyTriageCommand(cardId, {
          type: 'specifyTriageCard',
          input: { cardId, title: parsed.title, description: parsed.description },
        });
        // specifyTriageCard stamps triageSpecified but stays in triage (agent needs
        // that for clarify→decompose). Guest Specify still lands in todo.
        await applyTriageCommand(cardId, {
          type: 'leaveTriageToTodo',
          input: { id: cardId },
        });
      } catch (reason) {
        if (reason instanceof HostRequestError) {
          throw new Error(reason.message);
        }
        throw reason;
      }
    },
    onApplySwarmTemplate: async (input) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      if (latestProjects.status !== 'ready') {
        throw new Error(
          latestProjects.status === 'loading'
            ? 'Projects are still loading'
            : latestProjects.message,
        );
      }
      const workers = input.workers.map((worker) => ({
        title: worker.title,
        assigneeProjectId: resolveProjectName(worker.projectName, latestProjects.projects),
      }));
      const verifier = {
        title: input.verifier.title,
        assigneeProjectId: resolveProjectName(input.verifier.projectName, latestProjects.projects),
      };
      const assembler = {
        title: input.assembler.title,
        assigneeProjectId: resolveProjectName(input.assembler.projectName, latestProjects.projects),
      };
      return applyAndSave(
        () => ({
          type: 'applySwarmTemplate',
          input: {
            rootTitle: input.rootTitle,
            rootDescription: input.rootDescription,
            workers,
            verifier,
            assembler,
          },
        }),
        host,
      );
    },
    onTriageDecompose: async (cardId) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      if (latestProjects.status !== 'ready') {
        throw new Error(
          latestProjects.status === 'loading'
            ? 'Projects are still loading'
            : latestProjects.message,
        );
      }
      const board = currentBoard ?? (await loadServiceDocument(host)).board;
      const card = board.tasks.find((task) => task.id === cardId);
      if (card === undefined) {
        throw new Error(`Card not found: ${cardId}`);
      }
      try {
        const generated = await generateText(host, {
          prompt: buildTriageUserPrompt(card),
          system: buildDecomposeSystemPrompt(card, latestProjects.projects),
        });
        const parsed = parseDecomposeModelText(generated.text, cardId, latestProjects.projects);
        if (parsed.kind === 'specify') {
          await applyTriageCommand(cardId, {
            type: 'specifyTriageCard',
            input: { cardId, title: parsed.title, description: parsed.description },
          });
          await applyTriageCommand(cardId, {
            type: 'leaveTriageToTodo',
            input: { id: cardId },
          });
          return;
        }
        await applyTriageCommand(cardId, {
          type: 'decomposeTriageCard',
          input: {
            cardId,
            kind: 'decompose',
            children: parsed.children,
            links: parsed.links,
          },
        });
      } catch (reason) {
        if (reason instanceof HostRequestError) {
          throw new Error(reason.message);
        }
        throw reason;
      }
    },
  };

  async function runGoalCatchUp(
    host: HostClient,
    board: BoardState,
    token: number,
    cardId?: string,
  ): Promise<void> {
    const key = selectedBoardSlug;
    const currentRun = goalCatchUps.get(key);
    if (currentRun !== undefined) {
      await currentRun;
      return;
    }
    const selectedCards =
      cardId === undefined ? board.tasks : board.tasks.filter((card) => card.id === cardId);
    const run = runGoalLoop({
      host,
      boardSlug: selectedBoardSlug,
      board: { ...board, tasks: selectedCards },
      apply: (type, input) => applyAndSave(() => ({ type, input }), host, token),
      isSelected: () => host === latestHost && token === selectionToken,
    });
    goalCatchUps.set(key, run);
    try {
      await run;
    } finally {
      if (goalCatchUps.get(key) === run) {
        goalCatchUps.delete(key);
      }
    }
  }

  async function applyTriageCommand(cardId: string, command: BoardWireCommand): Promise<void> {
    const run = tail.then(async () => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      const payload = (await serviceRequest(host, 'POST', '/v1/apply', {
        boardSlug: selectedBoardSlug,
        command,
      })) as unknown;
      const outcome = parseServiceDocument(payload);
      if (host === latestHost) {
        current += 1;
        if (commandEventChanged(outcome.events)) {
          currentEvents = outcome.events;
          renderer.setEvents(outcome.events);
        }
        currentBoard = outcome.board;
        renderer.renderBoard(outcome.board, handlers);
        if (deps.surface === 'panel') {
          await afterSelectedBoardPaint(host, outcome.board, {
            advanceCursorSlug: selectedBoardSlug,
            advancedEvents: outcome.events,
          });
        } else {
          await resyncSessionSubscriptions(host, outcome.board);
        }
        if (outcome.notice !== undefined) {
          renderer.setTriageNotice(cardId, outcome.notice);
        }
      }
    });
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    await run;
  }

  async function ready(host: HostClient): Promise<void> {
    renderer.showBoardLoading();
    selectionToken += 1;
    const hostChanged = latestHost !== undefined && latestHost !== host;
    latestHost = host;
    if (hostChanged) {
      unreadClearedThisMount = false;
    }
    stopProjects?.();
    stopProjects = undefined;
    stopServiceEvents?.();
    stopAllSessionSubscriptions();
    stopServiceEvents = host.onServiceEvent((event) => {
      if (event.topic !== 'kanban-flow.board-changed' || host !== latestHost) {
        return;
      }
      const eventToken = current;
      void loadServiceDocument(host).then(
        (document) => {
          if (eventToken !== current || host !== latestHost) {
            return;
          }
          currentEvents = document.events;
          currentBoard = document.board;
          renderer.setEvents(document.events);
          renderer.renderBoard(document.board, handlers);
          void afterSelectedBoardPaint(host, document.board);
        },
        (reason: unknown) => {
          if (eventToken !== current || host !== latestHost) {
            return;
          }
          stopAllSessionSubscriptions();
          if (reason instanceof Error) {
            renderer.renderError(reason.message, () => {
              void ready(host);
            });
          } else {
            renderer.clear();
          }
        },
      );
    });
    latestProjects = { status: 'loading', projects: [] };
    stopProjects = subscribeHostProjects(host, (projects) => {
      if (host !== latestHost) {
        return;
      }
      latestProjects = projects;
      renderer.setProjects(projects);
      const catalogBody = projectCatalogBody(projects);
      if (catalogBody === undefined) {
        return;
      }
      void serviceRequest(host, 'POST', '/v1/project-catalog', catalogBody).catch(() => {
        // A failed catalog publish must not change the board and must not retry.
      });
    });
    const token = ++current;
    try {
      const document = await loadServiceDocument(host);
      if (token !== current) {
        return;
      }
      currentEvents = document.events;
      currentBoard = document.board;
      renderer.setEvents(document.events);
      renderer.setBoards(currentBoards, selectedBoardSlug, {
        onSelectBoard: (slug) => {
          void host.storage.set(SELECTED_BOARD_KEY, slug).then(() => ready(host));
        },
        onCreateBoard: async (input) => {
          await serviceRequest(host, 'POST', '/v1/apply', {
            command: { type: 'createBoard', input },
          });
          await ready(host);
        },
        onRenameBoard: async (input) => {
          await serviceRequest(host, 'POST', '/v1/apply', {
            boardSlug: selectedBoardSlug,
            command: { type: 'renameBoard', input },
          });
          await ready(host);
        },
        onArchiveBoard: async () => {
          await serviceRequest(host, 'POST', '/v1/apply', {
            boardSlug: selectedBoardSlug,
            command: { type: 'archiveBoard', input: {} },
          });
          await ready(host);
        },
        onRestoreBoard: async (slug) => {
          await serviceRequest(host, 'POST', '/v1/apply', {
            boardSlug: slug,
            command: { type: 'restoreBoard', input: {} },
          });
          await host.storage.set(SELECTED_BOARD_KEY, slug);
          await ready(host);
        },
      });
      renderer.renderBoard(document.board, handlers);
      await afterSelectedBoardPaint(host, document.board, {
        runGoalCatchUp: true,
      });
    } catch (reason) {
      if (token !== current) {
        return;
      }
      stopAllSessionSubscriptions();
      if (reason instanceof Error) {
        // Retry runs the same load again on the same host; a newer load always wins by token.
        renderer.renderError(reason.message, () => {
          void ready(host);
        });
        return;
      }
      renderer.clear();
    }
  }

  return ready;
}
