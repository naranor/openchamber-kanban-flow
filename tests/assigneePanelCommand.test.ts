import { beforeAll, describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type GuestProject, type JsonValue } from '@openchamber/sdk';
import type { BoardState } from '../src/domain/index.ts';
import type { ProjectsState } from '../src/host/projects.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  inputEvent,
  installDom,
  NO_RETRY,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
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
  assigneeButtons,
  assigneeSection,
  assigneeTrigger,
  assigneeTriggerText,
  cardNode,
  columnNode,
  commentButton,
  commentField,
  dragEvent,
  dragStub,
  mountBoard,
  completePrompt,
  movePrompt,
  panel,
  panelButton,
  panelField,
  panelText,
  pickAddParent,
  pickAssignee,
  removeParentButton,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };
const P2: GuestProject = { id: 'p2', name: 'Docs', directory: '/docs' };

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly assignCalls: Array<{ cardId: string; projectId: string }>;
  readonly clearCalls: string[];
  readonly linkCalls: Array<{ childId: string; parentId: string }>;
  readonly unlinkCalls: Array<{ childId: string; parentId: string }>;
  readonly assignGates: Array<Deferred<BoardState>>;
  readonly clearGates: Array<Deferred<BoardState>>;
  readonly linkGates: Array<Deferred<BoardState>>;
  readonly unlinkGates: Array<Deferred<BoardState>>;
  readonly commentGates: Array<Deferred<BoardState>>;
  readonly labelGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
  readonly moveGates: Array<Deferred<BoardState>>;
}

function setup(
  board: BoardState,
  projects: ProjectsState = { status: 'ready', projects: [P1, P2] },
): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const assignCalls: Harness['assignCalls'] = [];
  const clearCalls: string[] = [];
  const linkCalls: Harness['linkCalls'] = [];
  const unlinkCalls: Harness['unlinkCalls'] = [];
  const assignGates: Harness['assignGates'] = [];
  const clearGates: Harness['clearGates'] = [];
  const linkGates: Harness['linkGates'] = [];
  const unlinkGates: Harness['unlinkGates'] = [];
  const commentGates: Harness['commentGates'] = [];
  const labelGates: Harness['labelGates'] = [];
  const createGates: Harness['createGates'] = [];
  const editGates: Harness['editGates'] = [];
  const moveGates: Harness['moveGates'] = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
    gates.push(gate);
    return gate.promise;
  };
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onUpdateCard: () => hold(editGates),
    onMoveCard: () => hold(moveGates),
    onAddComment: () => hold(commentGates),
    onSetUserLabel: () => hold(labelGates),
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
    onOpenUrl: () => Promise.resolve(),
  };
  renderer.setProjects(projects);
  renderer.renderBoard(board, handlers);
  return {
    root,
    renderer,
    handlers,
    assignCalls,
    clearCalls,
    linkCalls,
    unlinkCalls,
    assignGates,
    clearGates,
    linkGates,
    unlinkGates,
    commentGates,
    labelGates,
    createGates,
    editGates,
    moveGates,
  };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const gate = gates[index];
  if (gate === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return gate;
}

describe('assignee command interaction and lifecycle', () => {
  test('picking a project and clicking Unassign persist once, and blank project id surfaces error', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
      [P1, { id: '  ', name: 'BlankId', directory: '/blank' }],
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    pickAssignee(root, 'p1');
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(assigneeTriggerText(root)).toBe('App');
    expect(assigneeButtons(root)).toEqual(['Unassign']);
    expect(fake.serviceBoard()?.tasks[0]?.assigneeProjectId).toBe('p1');

    assigneeButton(root, 'Unassign').click();
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(assigneeTriggerText(root)).toBe('Unassigned');
    expect(assigneeButtons(root)).toEqual([]);
    expect('assigneeProjectId' in (fake.serviceBoard()?.tasks[0] ?? {})).toBe(false);

    pickAssignee(root, '  ');
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(assigneeSection(root)?.querySelector('.card-assignee-error')?.textContent).toBe(
      'Project id is required',
    );
    expect(assigneeTriggerText(root)).toBe('Unassigned');
  });

  test('busy states disable controls, hold card switching, and assigneeError alone does not hold', async () => {
    const h = setup(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();

    pickAssignee(h.root, 'p2');
    expect(h.assignCalls).toEqual([{ cardId: 'a', projectId: 'p2' }]);
    expect(assigneeTrigger(h.root).disabled).toBe(true);
    expect(assigneeTriggerText(h.root)).toBe('App');
    expect(assigneeButton(h.root, 'Unassign').disabled).toBe(true);
    expect(assigneeButton(h.root, 'Unassign').getAttribute('data-loading')).toBe('false');

    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    gateAt(h.assignGates, 0).reject(new Error('boom'));
    await settle();

    expect(assigneeSection(h.root)?.querySelector('.card-assignee-error')?.textContent).toBe(
      'boom',
    );
    expect(assigneeTrigger(h.root).disabled).toBe(false);
    expect(assigneeButton(h.root, 'Unassign').disabled).toBe(false);

    // assigneeError alone does not prevent switching cards
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');

    // Busy clear shows data-loading="true"
    cardNode(h.root, 'a').click();
    assigneeButton(h.root, 'Unassign').click();
    expect(h.clearCalls).toEqual(['a']);
    expect(assigneeTrigger(h.root).disabled).toBe(true);
    expect(assigneeButton(h.root, 'Unassign').disabled).toBe(true);
    expect(assigneeButton(h.root, 'Unassign').getAttribute('data-loading')).toBe('true');

    gateAt(h.clearGates, 0).reject(7);
    await settle();
    expect(assigneeSection(h.root)?.querySelector('.card-assignee-error')?.textContent).toBe('7');
    expect(assigneeTrigger(h.root).disabled).toBe(false);
    expect(assigneeButton(h.root, 'Unassign').disabled).toBe(false);
    expect(assigneeButton(h.root, 'Unassign').getAttribute('data-loading')).toBe('false');
  });

  test('large assign succeeds through service without guest storage writes', async () => {
    const bigTask = {
      ...seedCard('a', 'todo'),
      description: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES - 160),
    };
    const hugeId = 'p'.repeat(200);
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(bigTask))]]), [
      { id: hugeId, name: 'Huge', directory: '/huge' },
    ]);
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    pickAssignee(root, hugeId);
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(assigneeSection(root)?.querySelector('.card-assignee-error')).toBeNull();
    expect(fake.serviceBoard()?.tasks[0]?.assigneeProjectId).toBe(hugeId);
    expect(assigneeTrigger(root).disabled).toBe(false);
  });

  test('Unassign remains enabled when error state with empty projects disables trigger, and already-selected pick does not fire', async () => {
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1'))),
        ],
      ]),
      [P1],
    );
    const { root, renderer } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    // Already selected p1 -> closes popup without calling storage or handler
    pickAssignee(root, 'p1');
    await settle();
    expect(assigneeSection(root)?.querySelector('.oc-sdk-popup')).toBeNull();
    expect(fake.setCalls).toBe(0);

    // Host error + [] disables trigger while keeping Unassign clickable
    renderer.setProjects({
      status: 'error',
      projects: [],
      message: 'Failed to load projects',
    });
    panelButton(root, 'Close').click();
    cardNode(root, 'a').click();
    expect(assigneeTrigger(root).disabled).toBe(true);
    expect(assigneeButton(root, 'Unassign').disabled).toBe(false);

    assigneeButton(root, 'Unassign').click();
    await settle();
    expect(fake.setCalls).toBe(0);
    expect(assigneeButtons(root)).toEqual([]);
  });

  test('bidirectional non-blocking with comments, name form, edit, close, moves, create form, and drag-and-drop', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo', 'A', undefined, 'p1')));
    cardNode(h.root, 'a').click();

    // Busy assign does not block Send, Change name, Edit, Close, Move to, +, or drag-and-drop
    pickAssignee(h.root, 'p2');
    setField(commentField(h.root, 'Comment'), 'hi');
    commentButton(h.root, 'Send').click();
    expect(h.commentGates).toHaveLength(1);
    gateAt(h.commentGates, 0).reject(new Error('c-err'));
    await settle();
    expect(assigneeTrigger(h.root).disabled).toBe(true);

    commentButton(h.root, 'Change name').click();
    expect(commentButton(h.root, 'Save name')).toBeDefined();
    commentButton(h.root, 'Cancel').click();

    columnNode(h.root, 'todo')
      .querySelector<HTMLButtonElement>('.board-column-header button')
      ?.click();
    expect(h.root.querySelector('.board-card-form')).not.toBeNull();

    panelButton(h.root, 'Move to Done').click();
    expect(completePrompt(h.root)).not.toBeNull();

    const transfer = dragStub();
    cardNode(h.root, 'a').dispatchEvent(dragEvent('dragstart', transfer));
    const over = dragEvent('dragover', transfer);
    columnNode(h.root, 'ready').dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);

    panelButton(h.root, 'Edit').click();
    expect(assigneeSection(h.root)).toBeNull();
    panelButton(h.root, 'Cancel').click();
    panelButton(h.root, 'Close').click();
    expect(panel(h.root)).toBeNull();
    gateAt(h.assignGates, 0).resolve(
      boardWithLabel('Ann', seedCard('a', 'todo', 'A', undefined, 'p2')),
    );
    await settle();

    // Busy Send / Save name / nameEditing do not block assignee select or Unassign
    const h2 = setup(boardWithLabel('Ann', seedCard('a', 'todo', 'A', undefined, 'p1')));
    cardNode(h2.root, 'a').click();
    commentButton(h2.root, 'Change name').click();
    expect(assigneeTrigger(h2.root).disabled).toBe(false);
    expect(assigneeButton(h2.root, 'Unassign').disabled).toBe(false);

    commentButton(h2.root, 'Save name').click();
    expect(assigneeTrigger(h2.root).disabled).toBe(false);
    assigneeButton(h2.root, 'Unassign').click();
    expect(h2.clearCalls).toEqual(['a']);
    gateAt(h2.clearGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo', 'A')));
    await settle();
    expect(assigneeTriggerText(h2.root)).toBe('Unassigned');
  });

  test('busy assignee does not block Add parent or dependency Remove controls', async () => {
    const h = setup(
      boardOf(
        seedCard('a', 'todo', 'A', undefined, 'p1', ['b']),
        seedCard('b', 'done', 'B'),
        seedCard('c', 'todo', 'C'),
      ),
    );
    cardNode(h.root, 'a').click();

    pickAssignee(h.root, 'p2');
    expect(h.assignCalls).toEqual([{ cardId: 'a', projectId: 'p2' }]);
    expect(addParentTrigger(h.root).disabled).toBe(false);
    expect(removeParentButton(h.root, 'b').disabled).toBe(false);

    pickAddParent(h.root, 'c');
    expect(h.linkCalls).toEqual([{ childId: 'a', parentId: 'c' }]);
    gateAt(h.linkGates, 0).reject(new Error('link fail'));
    await settle();

    removeParentButton(h.root, 'b').click();
    expect(h.unlinkCalls).toEqual([{ childId: 'a', parentId: 'b' }]);
    gateAt(h.unlinkGates, 0).reject(new Error('unlink fail'));
    await settle();

    gateAt(h.assignGates, 0).resolve(
      boardOf(
        seedCard('a', 'todo', 'A', undefined, 'p2', ['b']),
        seedCard('b', 'done', 'B'),
        seedCard('c', 'todo', 'C'),
      ),
    );
    await settle();
  });

  test('Edit mode preserves assigneeBusy and assigneeError, clears detail.error, and applies late resolve or reject on Cancel', async () => {
    // Reject during edit
    const hReject = setup(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')));
    cardNode(hReject.root, 'a').click();
    panelButton(hReject.root, 'Edit').click();
    panelButton(hReject.root, 'Save').click();
    gateAt(hReject.editGates, 0).reject(new Error('edit boom'));
    await settle();
    panelButton(hReject.root, 'Cancel').click();
    expect(panelText(hReject.root, '.card-detail-error')).toBe('');

    pickAssignee(hReject.root, 'p2');
    panelButton(hReject.root, 'Edit').click();
    setField(panelField(hReject.root, 'Description'), 'D');
    gateAt(hReject.assignGates, 0).reject(new Error('late assign err'));
    await settle();
    expect(assigneeSection(hReject.root)).toBeNull();
    expect(panelField(hReject.root, 'Description').value).toBe('D');

    panelButton(hReject.root, 'Cancel').click();
    expect(assigneeSection(hReject.root)?.querySelector('.card-assignee-error')?.textContent).toBe(
      'late assign err',
    );
    // Edit again preserves assigneeError while clearing detail.error
    panelButton(hReject.root, 'Edit').click();
    panelButton(hReject.root, 'Cancel').click();
    expect(assigneeSection(hReject.root)?.querySelector('.card-assignee-error')?.textContent).toBe(
      'late assign err',
    );

    // Resolve during edit keeps draft 'D' and shows updated project after Cancel
    const hResolve = setup(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')));
    cardNode(hResolve.root, 'a').click();
    pickAssignee(hResolve.root, 'p2');
    panelButton(hResolve.root, 'Edit').click();
    setField(panelField(hResolve.root, 'Description'), 'D');
    gateAt(hResolve.assignGates, 0).resolve(boardOf(seedCard('a', 'todo', 'A', undefined, 'p2')));
    await settle();
    expect(panelField(hResolve.root, 'Description').value).toBe('D');
    panelButton(hResolve.root, 'Cancel').click();
    expect(assigneeTriggerText(hResolve.root)).toBe('Docs');
  });

  test('gone card, Close+reopen isolation, load error repaint, and preserving create form and move prompt', async () => {
    // Disappearing card on renderBoard drops panel and clears assignee state
    const hGone = setup(boardOf(seedCard('a', 'todo')));
    cardNode(hGone.root, 'a').click();
    pickAssignee(hGone.root, 'p1');
    hGone.renderer.renderBoard(boardOf(), hGone.handlers);
    expect(panel(hGone.root)).toBeNull();
    gateAt(hGone.assignGates, 0).reject(new Error('ignored'));
    await settle();
    hGone.renderer.renderBoard(boardOf(seedCard('a', 'todo')), hGone.handlers);
    cardNode(hGone.root, 'a').click();
    expect(assigneeTrigger(hGone.root).disabled).toBe(false);
    expect(assigneeSection(hGone.root)?.querySelector('.card-assignee-error')).toBeNull();

    // Close + reopen while in flight shows non-busy panel, ignores old error, and paints updated resolve
    const hReopen = setup(boardOf(seedCard('a', 'todo')));
    cardNode(hReopen.root, 'a').click();
    pickAssignee(hReopen.root, 'p1');
    panelButton(hReopen.root, 'Close').click();
    cardNode(hReopen.root, 'a').click();
    expect(assigneeTrigger(hReopen.root).disabled).toBe(false);
    gateAt(hReopen.assignGates, 0).reject(new Error('stale reject'));
    await settle();
    expect(assigneeSection(hReopen.root)?.querySelector('.card-assignee-error')).toBeNull();

    pickAssignee(hReopen.root, 'p2');
    panelButton(hReopen.root, 'Close').click();
    cardNode(hReopen.root, 'a').click();
    expect(assigneeTrigger(hReopen.root).disabled).toBe(false);
    gateAt(hReopen.assignGates, 1).resolve(boardOf(seedCard('a', 'todo', 'A', undefined, 'p2')));
    await settle();
    expect(assigneeTriggerText(hReopen.root)).toBe('Docs');
    expect(assigneeSection(hReopen.root)?.querySelector('.card-assignee-error')).toBeNull();

    // Load errors (Error and non-Error) drop panel, and pending resolve repaints board cleanly
    for (const err of ['Error', 'plain'] as const) {
      const hLoad = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
      cardNode(hLoad.root, 'a').click();
      pickAssignee(hLoad.root, 'p1');
      if (err === 'Error') {
        hLoad.renderer.renderError('load err', NO_RETRY);
      } else {
        hLoad.renderer.clear();
      }
      expect(panel(hLoad.root)).toBeNull();
      gateAt(hLoad.assignGates, 0).resolve(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')));
      await settle();
      expect(hLoad.root.querySelector('.board-columns')).not.toBeNull();
      expect(panel(hLoad.root)).toBeNull();
      expect(movePrompt(hLoad.root)).toBeNull();
      cardNode(hLoad.root, 'a').click();
      expect(assigneeTrigger(hLoad.root).disabled).toBe(false);
      expect(assigneeSection(hLoad.root)?.querySelector('.card-assignee-error')).toBeNull();
    }

    // Without load error: create form, move prompt, and renderBoard preserve state cleanly
    const hKeep = setup(boardOf(seedCard('a', 'todo')));
    cardNode(hKeep.root, 'a').click();
    columnNode(hKeep.root, 'todo')
      .querySelector<HTMLButtonElement>('.board-column-header button')
      ?.click();
    const formInput = hKeep.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (formInput !== null) {
      formInput.value = 'Draft';
      formInput.dispatchEvent(inputEvent());
    }
    panelButton(hKeep.root, 'Move to Done').click();
    pickAssignee(hKeep.root, 'p1');
    hKeep.renderer.renderBoard(boardOf(seedCard('a', 'todo')), hKeep.handlers);
    expect(assigneeTrigger(hKeep.root).disabled).toBe(true);
    gateAt(hKeep.assignGates, 0).reject(new Error('keep prompt'));
    await settle();
    expect(completePrompt(hKeep.root)).not.toBeNull();
    expect(hKeep.root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe(
      'Draft',
    );
    expect(assigneeSection(hKeep.root)?.querySelector('.card-assignee-error')?.textContent).toBe(
      'keep prompt',
    );

    pickAssignee(hKeep.root, 'p1');
    gateAt(hKeep.assignGates, 1).resolve(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')));
    await settle();
    expect(completePrompt(hKeep.root)).not.toBeNull();
    expect(hKeep.root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe(
      'Draft',
    );
    expect(assigneeTriggerText(hKeep.root)).toBe('App');
  });

  test('panel and page surfaces mount identically and persist under service document', async () => {
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    const shared = { document: undefined as string | undefined, idCounter: 0 };
    const panelHost = fakeHost(store, [P1, P2], { shared });
    const pageHost = fakeHost(store, [P1, P2], { shared });
    const panelRoot = rootWithId();
    const pageRoot = rootWithId();
    await createBoardReady(new SurfaceRenderer(panelRoot, 'panel'), { surface: 'panel' })(
      panelHost.host,
    );
    await createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' })(
      pageHost.host,
    );

    cardNode(panelRoot, 'a').click();
    cardNode(pageRoot, 'a').click();
    expect(assigneeSection(panelRoot)?.textContent).toBe(assigneeSection(pageRoot)?.textContent);

    pickAssignee(panelRoot, 'p2');
    await settle();
    expect(panelHost.serviceBoard()?.tasks[0]?.assigneeProjectId).toBe('p2');
    expect(assigneeTriggerText(panelRoot)).toBe('Docs');
    expect(assigneeButtons(panelRoot)).toEqual(['Unassign']);

    await createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' })(
      pageHost.host,
    );
    cardNode(pageRoot, 'a').click();
    expect([...(assigneeSection(panelRoot)?.children ?? [])].map((n) => n.className)).toEqual(
      [...(assigneeSection(pageRoot)?.children ?? [])].map((n) => n.className),
    );
    expect(assigneeSection(panelRoot)?.textContent).toBe(assigneeSection(pageRoot)?.textContent);
  });
});
