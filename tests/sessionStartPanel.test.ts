import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { GuestProject, JsonValue, StartSessionResult } from '@openchamber/sdk';
import type { BoardState } from '../src/domain/index.ts';
import type { ProjectsState } from '../src/host/projects.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import {
  type BoardHandlers,
  type StartCardSessionOutcome,
  SurfaceRenderer,
} from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import {
  boardOf,
  boardWithLabel,
  counterDeps,
  type Deferred,
  deferred,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  addParentTrigger,
  assigneeButton,
  assigneeTrigger,
  cardNode,
  columnNode,
  commentButton,
  commentField,
  completePrompt,
  completePromptButton,
  dragEvent,
  dragStub,
  eventSummaries,
  keydown,
  mountBoard,
  movePrompt,
  moveTrigger,
  panel,
  panelButton,
  removeParentButton,
  sessionButton,
  sessionErrorText,
  sessionIdText,
  sessionNotes,
  sessionSection,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };
const PANEL_ISO = '2026-12-05T11:00:00.000Z';

function isLoading(btn: HTMLButtonElement): boolean {
  return btn.getAttribute('data-loading') === 'true';
}

function normalizeSdkIds(html: string): string {
  return html
    .replace(/oc-sdk-\d+/g, 'oc-sdk-N')
    .replace(/<([a-z0-9-]+)([^>]*)>/gi, (_match, tag: string, attrs: string) => {
      const sorted =
        attrs
          .trim()
          .match(/[^\s=]+(?:="[^"]*")?/g)
          ?.sort()
          .join(' ') ?? '';
      return sorted === '' ? `<${tag}>` : `<${tag} ${sorted}>`;
    });
}

interface PanelHarness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly startCalls: string[];
  readonly openCalls: string[];
  readonly moveCalls: Array<{ cardId: string; columnId: string }>;
  readonly assignCalls: Array<{ cardId: string; projectId: string }>;
  readonly clearCalls: string[];
  readonly linkCalls: Array<{ childId: string; parentId: string }>;
  readonly unlinkCalls: Array<{ childId: string; parentId: string }>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
  readonly moveGates: Array<Deferred<BoardState>>;
  readonly clearGates: Array<Deferred<BoardState>>;
  readonly assignGates: Array<Deferred<BoardState>>;
  readonly linkGates: Array<Deferred<BoardState>>;
  readonly unlinkGates: Array<Deferred<BoardState>>;
  readonly startGates: Array<Deferred<StartCardSessionOutcome>>;
  readonly openGates: Array<Deferred<void>>;
}

function setup(
  board: BoardState,
  projects: ProjectsState = { status: 'ready', projects: [P1] },
): PanelHarness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const startCalls: string[] = [];
  const openCalls: string[] = [];
  const moveCalls: PanelHarness['moveCalls'] = [];
  const assignCalls: PanelHarness['assignCalls'] = [];
  const clearCalls: string[] = [];
  const linkCalls: PanelHarness['linkCalls'] = [];
  const unlinkCalls: PanelHarness['unlinkCalls'] = [];
  const createGates: PanelHarness['createGates'] = [];
  const editGates: PanelHarness['editGates'] = [];
  const moveGates: PanelHarness['moveGates'] = [];
  const clearGates: PanelHarness['clearGates'] = [];
  const assignGates: PanelHarness['assignGates'] = [];
  const linkGates: PanelHarness['linkGates'] = [];
  const unlinkGates: PanelHarness['unlinkGates'] = [];
  const startGates: PanelHarness['startGates'] = [];
  const openGates: PanelHarness['openGates'] = [];

  const hold = <T>(gates: Array<Deferred<T>>): Promise<T> => {
    const gate = deferred<T>();
    gates.push(gate);
    return gate.promise;
  };

  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onUpdateCard: () => hold(editGates),
    onMoveCard: (cardId, columnId) => {
      moveCalls.push({ cardId, columnId });
      return hold(moveGates);
    },
    onSetCardAssignee: (cardId, projectId) => {
      assignCalls.push({ cardId, projectId });
      return hold(assignGates);
    },
    onClearCardAssignee: (cardId) => {
      clearCalls.push(cardId);
      return hold(clearGates);
    },
    onLinkCardParent: (childId, parentId) => {
      linkCalls.push({ childId, parentId });
      return hold(linkGates);
    },
    onUnlinkCardParent: (childId, parentId) => {
      unlinkCalls.push({ childId, parentId });
      return hold(unlinkGates);
    },
    onStartCardSession: (cardId) => {
      startCalls.push(cardId);
      return hold(startGates);
    },
    onOpenCardSession: (cardId) => {
      openCalls.push(cardId);
      return hold(openGates);
    },
    onOpenUrl: () => Promise.resolve(),
  };

  renderer.setProjects(projects);
  renderer.renderBoard(board, handlers);
  return {
    root,
    renderer,
    handlers,
    startCalls,
    openCalls,
    moveCalls,
    assignCalls,
    clearCalls,
    linkCalls,
    unlinkCalls,
    createGates,
    editGates,
    moveGates,
    clearGates,
    assignGates,
    linkGates,
    unlinkGates,
    startGates,
    openGates,
  };
}

describe('section.card-session states and live setProjects sync', () => {
  test('renders unstarted ready card states cleanly and allows start with an open parent', async () => {
    // 1. Unassigned ready card even under loading projects
    const unassigned = setup(boardOf(seedCard('r', 'ready', 'R')), {
      status: 'loading',
      projects: [],
    });
    cardNode(unassigned.root, 'r').click();
    expect(sessionButton(unassigned.root, 'Start').disabled).toBe(true);
    expect(sessionNotes(unassigned.root)).toEqual(['Project is required to start']);

    // 2. Assigned card under loading, error, unavailable, ready
    const loading = setup(boardOf(seedCard('r', 'ready', 'R', undefined, 'p1')), {
      status: 'loading',
      projects: [],
    });
    cardNode(loading.root, 'r').click();
    expect(sessionButton(loading.root, 'Start').disabled).toBe(true);
    expect(sessionNotes(loading.root)).toEqual(['Loading projects...']);

    const errored = setup(boardOf(seedCard('r', 'ready', 'R', undefined, 'p1')), {
      status: 'error',
      projects: [],
      message: 'Failed to load projects',
    });
    cardNode(errored.root, 'r').click();
    expect(sessionButton(errored.root, 'Start').disabled).toBe(true);
    expect(sessionNotes(errored.root)).toEqual(['Failed to load projects']);

    const unavailable = setup(boardOf(seedCard('r', 'ready', 'R', undefined, 'p1')), {
      status: 'ready',
      projects: [{ id: 'other', name: 'Other', directory: '/other' }],
    });
    cardNode(unavailable.root, 'r').click();
    expect(sessionButton(unavailable.root, 'Start').disabled).toBe(true);
    expect(sessionNotes(unavailable.root)).toEqual(['Assigned project is unavailable: p1']);

    const readyOk = setup(boardOf(seedCard('r', 'ready', 'R', undefined, 'p1')), {
      status: 'ready',
      projects: [P1],
    });
    cardNode(readyOk.root, 'r').click();
    expect(sessionButton(readyOk.root, 'Start').disabled).toBe(false);
    expect(sessionNotes(readyOk.root)).toEqual([]);

    // 3. Ready card with open parent P1: Start proceeds past Phase 1 into host.startSession
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardOf(
              seedCard('c', 'ready', 'Child', undefined, 'p1', ['p1-card']),
              seedCard('p1-card', 'todo', 'P1'),
            ),
          ),
        ],
      ]),
      [P1],
    );
    const mounted = await mountBoard(fake, { ...counterDeps(), nowIso: () => PANEL_ISO });
    cardNode(mounted.root, 'c').click();
    expect(sessionButton(mounted.root, 'Start').disabled).toBe(false);
    sessionButton(mounted.root, 'Start').click();
    await settle();
    expect(fake.startSessionCalls).toBe(1);
    expect(sessionErrorText(mounted.root)).toBeFalsy();
  });

  test('setProjects syncs section.card-session in place, preserves comment drafts & Assignee disabled during busy, and matches full paint outerHTML', () => {
    const board = boardWithLabel('Ann', seedCard('r', 'ready', 'Ready', undefined, 'p1'));
    const h = setup(board, { status: 'loading', projects: [] });
    cardNode(h.root, 'r').click();

    const commentInput = commentField(h.root, 'Comment');
    setField(commentInput, 'draft note');
    const secBefore = sessionSection(h.root);

    // Transition loading -> ready -> error -> ready
    h.renderer.setProjects({ status: 'ready', projects: [P1] });
    expect(sessionSection(h.root)).toBe(secBefore);
    expect(commentField(h.root, 'Comment')).toBe(commentInput);
    expect(commentInput.value).toBe('draft note');
    expect(sessionButton(h.root, 'Start').disabled).toBe(false);
    expect(sessionNotes(h.root)).toEqual([]);

    // Equal state causes zero DOM mutations
    const observer = new window.MutationObserver(() => undefined);
    observer.observe(h.root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    h.renderer.setProjects({ status: 'ready', projects: [P1] });
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();

    h.renderer.setProjects({ status: 'error', projects: [], message: 'Failed to load projects' });
    expect(sessionButton(h.root, 'Start').disabled).toBe(true);
    expect(sessionNotes(h.root)).toEqual(['Failed to load projects']);

    // Verify outerHTML parity against a fresh full paint
    const freshRoot = rootWithId();
    const freshRenderer = new SurfaceRenderer(freshRoot, 'page');
    freshRenderer.setProjects({
      status: 'error',
      projects: [],
      message: 'Failed to load projects',
    });
    freshRenderer.renderBoard(board, UNUSED_HANDLERS);
    cardNode(freshRoot, 'r').click();
    expect(normalizeSdkIds(sessionSection(h.root)?.outerHTML ?? '')).toBe(
      normalizeSdkIds(sessionSection(freshRoot)?.outerHTML ?? ''),
    );

    // Ready again enables Start; clicking Start and firing setProjects preserves Assignee disabled
    h.renderer.setProjects({ status: 'ready', projects: [P1] });
    sessionButton(h.root, 'Start').click();
    expect(assigneeTrigger(h.root).disabled).toBe(true);
    h.renderer.setProjects({
      status: 'ready',
      projects: [P1, { id: 'p2', name: 'Two', directory: '/2' }],
    });
    expect(assigneeTrigger(h.root).disabled).toBe(true);
    expect(sessionButton(h.root, 'Start').disabled).toBe(true);
    expect(isLoading(sessionButton(h.root, 'Start'))).toBe(true);

    // Close / clear disposes cleanly without throwing
    panelButton(h.root, 'Close').click();
    expect(sessionSection(h.root)).toBeNull();
    h.renderer.clear();
  });

  test('session projection patches session status in place and keeps the comment draft caret', () => {
    const board = boardWithLabel(
      'Ann',
      seedCard('r', 'running', 'Run', undefined, 'p1', undefined, 'ses-1'),
    );
    const h = setup(board);
    cardNode(h.root, 'r').click();

    const detail = panel(h.root);
    const session = sessionSection(h.root);
    const openButton = sessionButton(h.root, 'Open session');
    const commentInput = commentField(h.root, 'Comment');
    const scheduleInput = h.root.querySelector<HTMLInputElement>('input.card-schedule-input');
    setField(commentInput, 'keep this draft');
    commentInput.focus();
    commentInput.setSelectionRange(4, 4);

    h.renderer.setSessionProjections({
      r: { status: 'ready', activity: 'running', outcome: null },
    });

    expect(panel(h.root)).toBe(detail);
    expect(sessionSection(h.root)).toBe(session);
    expect(sessionButton(h.root, 'Open session')).toBe(openButton);
    expect(commentField(h.root, 'Comment')).toBe(commentInput);
    expect(commentInput.value).toBe('keep this draft');
    expect(document.activeElement).toBe(commentInput);
    expect(commentInput.selectionStart).toBe(4);
    expect(commentInput.selectionEnd).toBe(4);
    expect(h.root.querySelector('input.card-schedule-input')).toBe(scheduleInput);
    expect(h.root.querySelector('.card-session-status')?.textContent).toBe('Activity: running');
    expect(cardNode(h.root, 'r').querySelector('.board-card-session-status')?.textContent).toBe(
      'Activity: running',
    );

    h.renderer.setSessionProjections({
      r: { status: 'ready', activity: 'thinking', outcome: 'completed' },
    });

    expect(panel(h.root)).toBe(detail);
    expect(sessionSection(h.root)).toBe(session);
    expect(sessionButton(h.root, 'Open session')).toBe(openButton);
    expect(commentField(h.root, 'Comment')).toBe(commentInput);
    expect(commentInput.value).toBe('keep this draft');
    expect(document.activeElement).toBe(commentInput);
    expect(commentInput.selectionStart).toBe(4);
    expect(h.root.querySelector('.card-session-status')?.textContent).toBe(
      'Activity: thinking · Outcome: completed',
    );
    expect(cardNode(h.root, 'r').querySelector('.board-card-session-status')?.textContent).toBe(
      'Activity: thinking · Outcome: completed',
    );
  });

  test('detail follows a service move after reload with the static prior-session presentation', () => {
    const card = seedCard('r', 'running', 'Run', undefined, 'p1', undefined, 'ses-1');
    const h = setup(boardOf(card));
    cardNode(h.root, 'r').click();
    h.renderer.setSessionProjections({
      r: { status: 'ready', activity: 'idle', outcome: 'completed' },
    });
    expect(h.root.querySelector('.card-session-status')?.textContent).toBe(
      'Activity: idle · Outcome: completed',
    );

    // The reload after the service moved the card repaints the board with the card in review.
    h.renderer.renderBoard(boardOf({ ...card, columnId: 'review' }), h.handlers);

    expect(panel(h.root)).not.toBeNull();
    expect(h.root.querySelector('.card-session-status')).toBeNull();
    expect(sessionIdText(h.root)).toBe('Session: ses-1');
    expect(h.moveCalls).toEqual([]);
  });

  test('renders started cards across columns, handles warnings, clears error on Open, and clears error+warning on Unassign/Close', async () => {
    for (const col of ['ready', 'running', 'review', 'done', 'archived'] as const) {
      const board: BoardState = {
        columns: boardOf().columns,
        filters: col === 'archived' ? { showArchived: true } : {},
        tasks: [seedCard('s', col, 'Started', undefined, 'p1', undefined, 'ses-99')],
      };
      const h = setup(board);
      cardNode(h.root, 's').click();
      expect(sessionIdText(h.root)).toBe('Session: ses-99');
      expect(sessionButton(h.root, 'Open session').disabled).toBe(false);
      if (col === 'ready') {
        expect(sessionNotes(h.root)).toEqual(['Prior session is kept; Start opens a new run']);
      } else {
        expect(sessionNotes(h.root)).toEqual([]);
      }
      // Started section ignores setProjects
      h.renderer.setProjects({ status: 'error', projects: [], message: 'down' });
      expect(sessionButton(h.root, 'Open session').disabled).toBe(false);
      expect(sessionIdText(h.root)).toBe('Session: ses-99');
    }

    // Start warning survives Open session, Edit -> Cancel, Edit -> Save, and clears on Unassign / Close
    const h = setup(boardOf(seedCard('r', 'ready', 'Ready', undefined, 'p1')));
    cardNode(h.root, 'r').click();
    sessionButton(h.root, 'Start').click();
    const afterStart = {
      ...boardOf(seedCard('r', 'running', 'Ready', undefined, 'p1', undefined, 'ses-w')),
    };
    h.startGates[0]?.resolve({
      board: afterStart,
      warning: 'Session ses-w created (initial prompt no-model)',
    });
    await settle();
    expect(sessionNotes(h.root)).toEqual(['Session ses-w created (initial prompt no-model)']);

    // Failed Open sets sessionError while preserving sessionWarning; next Open clears sessionError while keeping warning
    sessionButton(h.root, 'Open session').click();
    h.openGates[0]?.reject(new Error('open failed'));
    await settle();
    expect(sessionErrorText(h.root)).toBe('open failed');
    expect(sessionNotes(h.root)).toEqual(['Session ses-w created (initial prompt no-model)']);

    sessionButton(h.root, 'Open session').click();
    expect(sessionErrorText(h.root)).toBeNull();
    expect(sessionNotes(h.root)).toEqual(['Session ses-w created (initial prompt no-model)']);
    h.openGates[1]?.resolve();
    await settle();

    // Edit -> Cancel & Edit -> Save preserve warning
    panelButton(h.root, 'Edit').click();
    panelButton(h.root, 'Cancel').click();
    expect(sessionNotes(h.root)).toEqual(['Session ses-w created (initial prompt no-model)']);
    panelButton(h.root, 'Edit').click();
    panelButton(h.root, 'Save').click();
    h.editGates[0]?.resolve(afterStart);
    await settle();
    expect(sessionNotes(h.root)).toEqual(['Session ses-w created (initial prompt no-model)']);

    // Unassign clears warning and error
    assigneeButton(h.root, 'Unassign').click();
    h.clearGates[0]?.resolve(boardOf(seedCard('r', 'running', 'Ready')));
    await settle();
    expect(sessionSection(h.root)).toBeNull();
  });

  test('renders fallback sessionError if card moved out of ready without session during Phase-3 error', async () => {
    const h = setup(boardOf(seedCard('r', 'ready', 'Ready', undefined, 'p1')));
    cardNode(h.root, 'r').click();
    sessionButton(h.root, 'Start').click();
    // Concurrent renderBoard moves card to todo without session while Start is in flight, then Start rejects.
    h.renderer.renderBoard(boardOf(seedCard('r', 'todo', 'Ready', undefined, 'p1')), h.handlers);
    h.startGates[0]?.reject(
      new Error('Session ses-1 was created on host, but saving the card failed: moved'),
    );
    await settle();

    expect(sessionSection(h.root)).not.toBeNull();
    expect(h.root.querySelector('section.card-session button')).toBeNull();
    expect(sessionErrorText(h.root)).toBe(
      'Session ses-1 was created on host, but saving the card failed: moved',
    );
  });
});

describe('holdsDrafts, load retention, locks, repeat-press, and two-surface E2E', () => {
  test('sessionBusy holds card switch and Escape while error/warning do not; Load keeps busy/error/warning; Close reopens non-busy while host lock catches duplicate Start', async () => {
    const h = setup(
      boardWithLabel(
        'Ann',
        seedCard('a', 'ready', 'A', undefined, 'p1'),
        seedCard('b', 'todo', 'B'),
      ),
    );
    cardNode(h.root, 'a').click();

    // Start busy holds switching & Escape
    sessionButton(h.root, 'Start').click();
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');
    keydown(h.root, 'Escape');
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    // Load keeps sessionBusy with disabled controls
    h.renderer.renderBoard(
      boardWithLabel(
        'Ann',
        seedCard('a', 'ready', 'A', undefined, 'p1'),
        seedCard('b', 'todo', 'B'),
      ),
      h.handlers,
    );
    expect(isLoading(sessionButton(h.root, 'Start'))).toBe(true);
    expect(assigneeTrigger(h.root).disabled).toBe(true);
    expect(assigneeButton(h.root, 'Unassign').disabled).toBe(true);
    expect(moveTrigger(h.root).disabled).toBe(true);
    expect(addParentTrigger(h.root).disabled).toBe(true);

    // Reject -> error does NOT hold card switch or Escape, and Load/onCreateCard keeps error & warning
    h.startGates[0]?.reject(new Error('boom'));
    await settle();
    expect(sessionErrorText(h.root)).toBe('boom');

    // onCreateCard result keeps sessionError
    h.root.querySelector<HTMLButtonElement>('section[data-column-id="todo"] button')?.click();
    const formInput = h.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (formInput === null) {
      throw new Error('create card form input missing');
    }
    setField(formInput, 'C');
    [...h.root.querySelectorAll<HTMLButtonElement>('.board-card-form button')]
      .find((b) => b.textContent === 'Create')
      ?.click();
    h.createGates[0]?.resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'ready', 'A', undefined, 'p1'),
        seedCard('b', 'todo', 'B'),
        seedCard('c', 'todo', 'C'),
      ),
    );
    await settle();
    expect(sessionErrorText(h.root)).toBe('boom');

    // Error alone allows switching to card b and Escape
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');
    cardNode(h.root, 'a').click();
    keydown(h.root, 'Escape');
    expect(panel(h.root)).toBeNull();

    // Real boardReady: Close during in-flight Start drops UI busy, reopening is non-busy, and clicking Start hits host lock error
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(boardOf(seedCard('a', 'ready', 'A', undefined, 'p1'))),
        ],
      ]),
      [P1],
    );
    const gate = deferred<StartSessionResult>();
    fake.nextStartSession(() => gate.promise);
    const { root } = await mountBoard(fake, { ...counterDeps(), nowIso: () => PANEL_ISO });
    cardNode(root, 'a').click();
    sessionButton(root, 'Start').click();
    await settle();
    panelButton(root, 'Close').click();
    cardNode(root, 'a').click();
    expect(isLoading(sessionButton(root, 'Start'))).toBe(false);
    sessionButton(root, 'Start').click();
    await settle();
    expect(sessionErrorText(root)).toBe('Session start already in progress for card: a');
    gate.resolve({ sessionId: 'ses-reopen', sent: 'sent', linked: true });
    await settle();
  });

  test('gone card or load error drops detail and ignores late Start/Open; Start resolving drops running move prompt while retaining other column prompt', async () => {
    const h = setup(boardOf(seedCard('a', 'ready', 'A', undefined, 'p1')));
    cardNode(h.root, 'a').click();
    sessionButton(h.root, 'Start').click();
    // Card gone on reload
    h.renderer.renderBoard(boardOf(), h.handlers);
    expect(panel(h.root)).toBeNull();
    h.startGates[0]?.reject(new Error('late reject'));
    await settle();
    expect(panel(h.root)).toBeNull();

    // Late Open error after renderError is ignored
    const started = setup(
      boardOf(seedCard('a', 'running', 'A', undefined, 'p1', undefined, 'ses-1')),
    );
    cardNode(started.root, 'a').click();
    sessionButton(started.root, 'Open session').click();
    started.renderer.renderError('load failed', () => undefined);
    started.openGates[0]?.reject(new Error('late open'));
    await settle();
    expect(panel(started.root)).toBeNull();

    // Move prompt targeting running drops on Start resolve, while targeting Done stays
    const hRunPrompt = setup(boardOf(seedCard('a', 'ready', 'A', undefined, 'p1')));
    cardNode(hRunPrompt.root, 'a').click();
    panelButton(hRunPrompt.root, 'Move to Running').click();
    hRunPrompt.moveGates[0]?.reject(new Error('retry'));
    await settle();
    expect(movePrompt(hRunPrompt.root)).not.toBeNull();
    sessionButton(hRunPrompt.root, 'Start').click();
    hRunPrompt.startGates[0]?.resolve({
      board: boardOf(seedCard('a', 'running', 'A', undefined, 'p1', undefined, 'ses-1')),
    });
    await settle();
    expect(movePrompt(hRunPrompt.root)).toBeNull();

    const hDonePrompt = setup(boardOf(seedCard('a', 'ready', 'A', undefined, 'p1')));
    cardNode(hDonePrompt.root, 'a').click();
    panelButton(hDonePrompt.root, 'Move to Done').click();
    expect(completePrompt(hDonePrompt.root)).not.toBeNull();
    sessionButton(hDonePrompt.root, 'Start').click();
    hDonePrompt.startGates[0]?.resolve({
      board: boardOf(seedCard('a', 'running', 'A', undefined, 'p1', undefined, 'ses-2')),
    });
    await settle();
    expect(completePrompt(hDonePrompt.root)).not.toBeNull();
  });

  test('same-card mutation locks disable Assignee, Unassign, Move, Move prompt, Dependencies (no spinners), and drag/drop while Edit/Close/Comments/Form/other card stay active', async () => {
    const board = boardWithLabel(
      'Ann',
      seedCard('a', 'ready', 'A', undefined, 'p1', ['p']),
      seedCard('p', 'done', 'Parent'),
      seedCard('b', 'todo', 'B'),
    );

    // Pre-open Move prompt to Done before Start -> Move button becomes disabled (no spinner), Cancel remains enabled
    const h = setup(board);
    cardNode(h.root, 'a').click();
    panelButton(h.root, 'Move to Done').click();
    sessionButton(h.root, 'Start').click();

    expect(assigneeTrigger(h.root).disabled).toBe(true);
    const unassignBtn = assigneeButton(h.root, 'Unassign');
    expect(unassignBtn.disabled).toBe(true);
    expect(isLoading(unassignBtn)).toBe(false);
    expect(moveTrigger(h.root).disabled).toBe(true);

    const promptConfirmBtn = completePromptButton(h.root, 'Confirm complete');
    const promptCancelBtn = completePromptButton(h.root, 'Cancel');
    expect(promptConfirmBtn.disabled).toBe(true);
    expect(isLoading(promptConfirmBtn)).toBe(false);
    expect(promptCancelBtn.disabled).toBe(false);

    expect(addParentTrigger(h.root).disabled).toBe(true);
    const remBtn = removeParentButton(h.root, 'p');
    expect(remBtn.disabled).toBe(true);
    expect(isLoading(remBtn)).toBe(false);

    // Edit, Close, comment input, create form remain interactive
    expect(panelButton(h.root, 'Edit').disabled).toBe(false);
    expect(panelButton(h.root, 'Close').disabled).toBe(false);
    expect(commentField(h.root, 'Comment').disabled).toBe(false);
    expect(commentButton(h.root, 'Send').disabled).toBe(false);

    // Clicking disabled Move or Unassign or Remove emits no handler calls
    promptConfirmBtn.click();
    unassignBtn.click();
    remBtn.click();
    expect(h.moveCalls).toEqual([]);
    expect(h.clearCalls).toEqual([]);
    expect(h.unlinkCalls).toEqual([]);

    // startDrag during Start calls preventDefault without is-dragging
    const startEvt = dragEvent('dragstart', dragStub());
    cardNode(h.root, 'a').dispatchEvent(startEvt);
    expect(startEvt.defaultPrevented).toBe(true);
    expect(cardNode(h.root, 'a').classList.contains('is-dragging')).toBe(false);

    // Pre-started dragCardId before Start becomes blocked on dragover and drop while Start is busy
    const hDrag = setup(board);
    cardNode(hDrag.root, 'a').click();
    const dragTransfer = dragStub();
    cardNode(hDrag.root, 'a').dispatchEvent(dragEvent('dragstart', dragTransfer));
    sessionButton(hDrag.root, 'Start').click();
    const overEvt = dragEvent('dragover', dragTransfer);
    columnNode(hDrag.root, 'todo').dispatchEvent(overEvt);
    expect(overEvt.defaultPrevented).toBe(false);
    expect(columnNode(hDrag.root, 'todo').classList.contains('is-drop-target')).toBe(false);
    columnNode(hDrag.root, 'todo').dispatchEvent(dragEvent('drop', dragTransfer));
    expect(hDrag.moveCalls).toEqual([]);

    // Other card b still drags cleanly
    const bTransfer = dragStub();
    cardNode(hDrag.root, 'b').dispatchEvent(dragEvent('dragstart', bTransfer));
    columnNode(hDrag.root, 'triage').dispatchEvent(dragEvent('drop', bTransfer));
    expect(hDrag.moveCalls).toEqual([{ cardId: 'b', columnId: 'triage' }]);
  });

  test('repeat press closes view detail and Open session stays the session control', async () => {
    const h = setup(
      boardWithLabel(
        'Ann',
        seedCard('started', 'running', 'Started', undefined, 'p1', undefined, 'ses-1'),
        seedCard('plain', 'ready', 'Plain', undefined, 'p1'),
      ),
    );

    cardNode(h.root, 'started').click();
    expect(h.openCalls).toEqual([]);
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('started');

    cardNode(h.root, 'started').click();
    expect(h.openCalls).toEqual([]);
    expect(panel(h.root)).toBeNull();

    cardNode(h.root, 'started').click();
    keydown(cardNode(h.root, 'started'), 'Enter');
    expect(h.openCalls).toEqual([]);
    expect(panel(h.root)).toBeNull();

    cardNode(h.root, 'started').click();
    const space = keydown(cardNode(h.root, 'started'), ' ');
    expect(space.defaultPrevented).toBe(true);
    expect(h.openCalls).toEqual([]);
    expect(panel(h.root)).toBeNull();

    cardNode(h.root, 'started').click();
    sessionButton(h.root, 'Open session').click();
    expect(h.openCalls).toEqual(['started']);
    h.openGates[0]?.resolve();
    await settle();

    setField(commentField(h.root, 'Comment'), 'unsent draft');
    cardNode(h.root, 'started').click();
    expect(h.openCalls).toHaveLength(1);
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('started');
    expect(commentField(h.root, 'Comment').value).toBe('unsent draft');
    setField(commentField(h.root, 'Comment'), '');

    panelButton(h.root, 'Edit').click();
    cardNode(h.root, 'started').click();
    expect(h.openCalls).toHaveLength(1);
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('started');
    panelButton(h.root, 'Cancel').click();
    cardNode(h.root, 'plain').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('plain');
    panelButton(h.root, 'Edit').click();
    cardNode(h.root, 'started').click();
    expect(h.openCalls).toHaveLength(1);
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('plain');
    panelButton(h.root, 'Cancel').click();

    cardNode(h.root, 'started').click();
    sessionButton(h.root, 'Open session').click();
    expect(h.openCalls).toHaveLength(2);
    cardNode(h.root, 'started').click();
    expect(h.openCalls).toHaveLength(2);
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('started');
    h.openGates[1]?.resolve();
    await settle();

    cardNode(h.root, 'plain').click();
    cardNode(h.root, 'plain').click();
    expect(h.openCalls).toHaveLength(2);
    expect(panel(h.root)).toBeNull();
  });

  test('panel + page E2E: ready -> Start -> running -> reload -> Open session / repeat press -> Unassign -> reload with timeline & zero focus/scroll regressions', async () => {
    const store = new Map<string, JsonValue>([
      [
        BOARD_STORAGE_KEY,
        serializeBoardState(
          boardWithLabel('Ann', seedCard('c1', 'ready', 'Build API', undefined, 'p1')),
        ),
      ],
    ]);
    const shared = { document: undefined as string | undefined, idCounter: 0 };
    const panelHost = fakeHost(store, [P1], { nowIso: () => PANEL_ISO, shared });
    const pageHost = fakeHost(store, [P1], { nowIso: () => PANEL_ISO, shared });
    const panelRoot = rootWithId();
    const pageRoot = rootWithId();
    panelHost.nextStartSession(async () => ({
      sessionId: 'ses-e2e',
      sent: 'sent',
      linked: true,
    }));

    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      const scrollBefore = scrollSpy.mock.calls.length;

      await createBoardReady(new SurfaceRenderer(panelRoot, 'panel'), { surface: 'panel' })(
        panelHost.host,
      );

      cardNode(panelRoot, 'c1').click();
      sessionButton(panelRoot, 'Start').click();
      await settle();

      expect(sessionIdText(panelRoot)).toBe('Session: ses-e2e');
      expect(eventSummaries(panelRoot)).toEqual([
        'Moved from Ready to Running',
        'Run started',
        'Started session ses-e2e on p1',
      ]);

      // Reload on page surface -> Open session button opens once; repeat press closes detail
      await createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' })(
        pageHost.host,
      );
      cardNode(pageRoot, 'c1').click();
      expect(sessionIdText(pageRoot)).toBe('Session: ses-e2e');
      sessionButton(pageRoot, 'Open session').click();
      await settle();
      cardNode(pageRoot, 'c1').click();
      await settle();
      expect(pageHost.openSessionIds).toEqual(['ses-e2e']);
      expect(pageRoot.querySelector('section.card-detail')).toBeNull();

      // Close the open run (leave Running) before Unassign
      panelButton(panelRoot, 'Move to Ready').click();
      await settle();
      expect(
        panelRoot.querySelector('section[data-column-id="ready"] [data-card-id="c1"]'),
      ).not.toBeNull();

      assigneeButton(panelRoot, 'Unassign').click();
      await settle();
      expect(sessionIdText(panelRoot)).toBeNull();
      sessionButton(panelRoot, 'Start');
      expect(eventSummaries(panelRoot)).toEqual([
        'Unassigned from p1',
        'Moved from Running to Ready',
        'Run ended (abandoned)',
        'Moved from Ready to Running',
        'Run started',
        'Started session ses-e2e on p1',
      ]);

      await createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' })(
        pageHost.host,
      );
      cardNode(pageRoot, 'c1').click();
      expect(sessionIdText(pageRoot)).toBeNull();
      sessionButton(pageRoot, 'Start');
      expect(eventSummaries(pageRoot)).toEqual([
        'Unassigned from p1',
        'Moved from Running to Ready',
        'Run ended (abandoned)',
        'Moved from Ready to Running',
        'Run started',
        'Started session ses-e2e on p1',
      ]);

      // Move-to-Ready opens the column select (one scrollIntoView).
      expect(scrollSpy.mock.calls.length).toBe(scrollBefore + 1);
    } finally {
      scrollSpy.mockRestore();
    }
  });
});
