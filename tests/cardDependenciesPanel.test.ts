import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type GuestProject, type JsonValue } from '@openchamber/sdk';
import type { BoardState, ColumnId } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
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
  boardWithFilters,
  counterDeps,
  type Deferred,
  deferred,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  addParentOptionLabels,
  addParentTrigger,
  addParentTriggerText,
  assigneeButton,
  assigneeTrigger,
  cardNode,
  childDependencyItems,
  childDependencyTitles,
  columnNode,
  commentButton,
  completePrompt,
  dependencyErrorText,
  dependencySection,
  dragEvent,
  dragStub,
  keydown,
  mountBoard,
  openAddParent,
  panel,
  panelButton,
  panelField,
  parentDependencyItems,
  parentDependencyTitles,
  pickAddParent,
  removeChildButton,
  removeParentButton,
  setField,
  tileChildProgressText,
} from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly linkCalls: Array<{ childId: string; parentId: string }>;
  readonly unlinkCalls: Array<{ childId: string; parentId: string }>;
  readonly moveCalls: Array<{ cardId: string; columnId: ColumnId }>;
  readonly linkGates: Array<Deferred<BoardState>>;
  readonly unlinkGates: Array<Deferred<BoardState>>;
  readonly moveGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
  readonly commentGates: Array<Deferred<BoardState>>;
  readonly labelGates: Array<Deferred<BoardState>>;
}

function setup(
  board: BoardState,
  opts: {
    readonly onLink?: () => void;
    readonly onUnlink?: () => void;
  } = {},
): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const linkCalls: Harness['linkCalls'] = [];
  const unlinkCalls: Harness['unlinkCalls'] = [];
  const moveCalls: Harness['moveCalls'] = [];
  const linkGates: Harness['linkGates'] = [];
  const unlinkGates: Harness['unlinkGates'] = [];
  const moveGates: Harness['moveGates'] = [];
  const createGates: Harness['createGates'] = [];
  const editGates: Harness['editGates'] = [];
  const commentGates: Harness['commentGates'] = [];
  const labelGates: Harness['labelGates'] = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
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
    onAddComment: () => hold(commentGates),
    onSetUserLabel: () => hold(labelGates),
    onLinkCardParent: (childId, parentId) => {
      opts.onLink?.();
      linkCalls.push({ childId, parentId });
      return hold(linkGates);
    },
    onUnlinkCardParent: (childId, parentId) => {
      opts.onUnlink?.();
      unlinkCalls.push({ childId, parentId });
      return hold(unlinkGates);
    },
    onOpenUrl: () => Promise.resolve(),
  };
  renderer.setProjects({ status: 'ready', projects: [P1] });
  renderer.renderBoard(board, handlers);
  return {
    root,
    renderer,
    handlers,
    linkCalls,
    unlinkCalls,
    moveCalls,
    linkGates,
    unlinkGates,
    moveGates,
    createGates,
    editGates,
    commentGates,
    labelGates,
  };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const gate = gates[index];
  if (gate === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return gate;
}

describe('card dependencies projection and tile counters', () => {
  test('renders N/M tile counters after comments including filter-hidden/archived children and survives setProjects', () => {
    const parent = {
      ...seedCard(
        'p',
        'todo',
        'Parent',
        [{ author: 'Ann', authorKind: 'human', text: 'hi', createdAtIso: 'T0' }],
        'p1',
      ),
      priority: 1,
    };
    const bare = seedCard('bare', 'todo', 'Bare');
    const cDone = seedCard('cd', 'done', 'Done Child', undefined, undefined, ['p']);
    const cArch = seedCard('ca', 'archived', 'Hidden Archived', undefined, undefined, ['p']);
    const cOpenFiltered = seedCard('co', 'todo', 'Hidden Open', undefined, undefined, [
      'p',
      'bare',
    ]);
    const board = boardWithFilters({ search: 'Parent' }, parent, bare, cDone, cArch, cOpenFiltered);
    const { root, renderer } = setup(boardOf(parent, bare, cDone, cArch, cOpenFiltered));

    expect(tileChildProgressText(root, 'p')).toBe('2/3 children');
    expect(
      [...cardNode(root, 'p').querySelectorAll('.board-card-meta > span')].map(
        (node) => node.textContent,
      ),
    ).toEqual(['Priority 1', 'App', '1 comment', '2/3 children']);
    expect(cardNode(root, 'p').querySelector('.board-card-children')?.getAttribute('title')).toBe(
      '2 of 3 children closed',
    );
    expect(tileChildProgressText(root, 'bare')).toBe('0/1 children');
    expect(tileChildProgressText(root, 'cd')).toBeNull();

    // Active filter still reads board.tasks for archived + filter-excluded child totals.
    renderer.renderBoard(board, UNUSED_HANDLERS);
    expect(tileChildProgressText(root, 'p')).toBe('2/3 children');

    // setProjects refreshes card meta in place while keeping .board-card-children accurate.
    renderer.setProjects({
      status: 'ready',
      projects: [{ id: 'p1', name: 'RenamedApp', directory: '/app' }],
    });
    expect(tileChildProgressText(root, 'p')).toBe('2/3 children');
    expect(cardNode(root, 'p').querySelector('.board-card-assignee')?.textContent).toBe(
      'RenamedApp',
    );
  });

  test('mounts section.card-dependencies in view mode only with ordered parents/children, searchable Add parent hints, and aria-labels', () => {
    const p2 = seedCard('p2', 'done', 'Dup');
    const p1 = seedCard('p1', 'archived', 'Dup');
    const c = seedCard('c', 'todo', 'Target', undefined, undefined, ['p1', 'p2']);
    const ch1 = seedCard('ch1', 'done', 'First Child', undefined, undefined, ['c']);
    const ch2 = seedCard('ch2', 'todo', 'Second Child', undefined, undefined, ['c']);
    const other = seedCard('other', 'archived', 'Hidden Archived Candidate');
    const otherVisible = seedCard('ov', 'ready', 'Dup');

    const h = setup(
      boardWithFilters({ search: 'Target' }, p2, p1, c, ch1, ch2, other, otherVisible),
    );
    cardNode(h.root, 'c').click();

    const detail = panel(h.root);
    const groups = [...(detail?.children ?? [])].map((node) => node.className);
    expect(groups).toEqual([
      'card-detail-primary',
      'card-detail-work',
      'card-detail-relations',
      'card-detail-discussion',
    ]);
    const primary = detail?.querySelector('.card-detail-primary');
    const relations = detail?.querySelector('.card-detail-relations');
    expect(primary?.querySelector('.card-detail-description')).not.toBeNull();
    expect(primary?.querySelector('.card-detail-actions')).not.toBeNull();
    expect(relations?.querySelector('.card-dependencies')).not.toBeNull();
    expect(detail?.querySelector('.card-detail-discussion .card-comments')).not.toBeNull();

    const section = dependencySection(h.root);
    expect(section).not.toBeNull();
    const dependencyDisclosure = section?.querySelector(':scope > details');
    expect(dependencyDisclosure?.tagName).toBe('DETAILS');
    expect((dependencyDisclosure as (HTMLElement & { open?: boolean }) | null)?.open).toBe(false);
    expect(
      [...(dependencyDisclosure?.children ?? [])]
        .filter((node) => node.tagName !== 'SUMMARY')
        .map((node) => node.className),
    ).toEqual(['card-dependencies-parents', 'card-dependencies-add', 'card-dependencies-children']);

    // Parents preserve exact parentIds order ['p1', 'p2'] with columnTitle and aria-labels.
    expect(parentDependencyItems(h.root).map((node) => node.dataset.dependencyId)).toEqual([
      'p1',
      'p2',
    ]);
    expect(parentDependencyTitles(h.root)).toEqual(['Dup', 'Dup']);
    expect(
      parentDependencyItems(h.root).map(
        (node) => node.querySelector('.card-dependency-status')?.textContent,
      ),
    ).toEqual(['Archived', 'Done']);
    expect(removeParentButton(h.root, 'p1').getAttribute('aria-label')).toBe('Remove parent Dup');

    // Children preserve board.tasks order ['ch1', 'ch2'] with Children N/M header.
    expect(
      section?.querySelector('.card-dependencies-children .card-dependencies-title')?.textContent,
    ).toBe('Children 1/2');
    expect(childDependencyItems(h.root).map((node) => node.dataset.dependencyId)).toEqual([
      'ch1',
      'ch2',
    ]);
    expect(childDependencyTitles(h.root)).toEqual(['First Child', 'Second Child']);
    expect(removeChildButton(h.root, 'ch1').getAttribute('aria-label')).toBe(
      'Remove child First Child',
    );

    // Searchable Add parent excludes self ('c') and existing parents ('p1', 'p2'), includes filter-hidden & archived cards with "Status · id" hint.
    expect(addParentTriggerText(h.root)).toBe('Select card');
    expect(addParentTrigger(h.root).disabled).toBe(false);
    openAddParent(h.root);
    expect(addParentOptionLabels(h.root)).toEqual([
      'First Child',
      'Second Child',
      'Hidden Archived Candidate',
      'Dup',
    ]);
    const hints = [
      ...h.root.querySelectorAll(
        'section.card-dependencies .card-dependencies-add .oc-sdk-option-hint',
      ),
    ].map((node) => node.textContent);
    expect(hints).toEqual([
      'Done \u00B7 ch1',
      'To Do \u00B7 ch2',
      'Archived \u00B7 other',
      'Ready \u00B7 ov',
    ]);

    // Search input filters candidate list.
    const searchBox = h.root.querySelector<HTMLInputElement>(
      'section.card-dependencies .card-dependencies-add .oc-sdk-popup-search input.oc-sdk-input',
    );
    expect(searchBox).not.toBeNull();
    if (searchBox !== null) {
      searchBox.value = 'Hidden';
      searchBox.dispatchEvent(inputEvent());
      expect(addParentOptionLabels(h.root)).toEqual(['Hidden Archived Candidate']);
    }

    // Empty parents/children and single-card disabled trigger.
    const solo = setup(boardOf(seedCard('only', 'todo', 'Only')));
    cardNode(solo.root, 'only').click();
    expect(
      dependencySection(solo.root)?.querySelector(
        '.card-dependencies-parents .card-dependencies-empty',
      )?.textContent,
    ).toBe('No parents');
    expect(
      dependencySection(solo.root)?.querySelector(
        '.card-dependencies-children .card-dependencies-title',
      )?.textContent,
    ).toBe('Children');
    expect(
      dependencySection(solo.root)?.querySelector(
        '.card-dependencies-children .card-dependencies-empty',
      )?.textContent,
    ).toBe('No children');
    expect(addParentTriggerText(solo.root)).toBe('No other cards');
    expect(addParentTrigger(solo.root).disabled).toBe(true);

    // Omitted in Edit mode.
    panelButton(h.root, 'Edit').click();
    expect(dependencySection(h.root)).toBeNull();
  });

  test('dangling parentIds in renderBoard throws synchronously before mounting detail or assignee/dependency controls', () => {
    const h = setup(
      boardOf(
        seedCard('p', 'todo', 'Parent'),
        seedCard('c', 'todo', 'Child', undefined, undefined, ['p']),
      ),
    );
    cardNode(h.root, 'c').click();
    expect(panel(h.root)).not.toBeNull();

    expect(() =>
      h.renderer.renderBoard(
        boardOf(seedCard('c', 'todo', 'Child', undefined, undefined, ['ghost'])),
        h.handlers,
      ),
    ).toThrow('Card not found: ghost');
    expect(panel(h.root)).toBeNull();
    expect(h.root.querySelector('section.card-assignee')).toBeNull();
    expect(h.root.querySelector('.card-dependency-item')).toBeNull();
  });
});

describe('card dependencies lifecycle, busy/error isolation, cascades, and surfaces', () => {
  test('link and unlink disable only dependency controls, preserve sibling pane responsiveness, and isolate holdsDrafts', async () => {
    const h = setup({
      ...boardOf(
        seedCard('a', 'todo', 'A', undefined, 'p1', ['p']),
        seedCard('b', 'todo', 'B'),
        seedCard('p', 'done', 'P'),
        seedCard('ch', 'todo', 'CH', undefined, undefined, ['a']),
      ),
      userLabel: 'Ann',
    });
    cardNode(h.root, 'a').click();

    // Link busy: disables Add parent + all Remove buttons; Edit/Close/Move/Assignee/Unassign/Send/+/drag stay enabled.
    pickAddParent(h.root, 'b');
    expect(h.linkCalls).toEqual([{ childId: 'a', parentId: 'b' }]);
    expect(addParentTrigger(h.root).disabled).toBe(true);
    expect(removeParentButton(h.root, 'p').disabled).toBe(true);
    expect(removeChildButton(h.root, 'ch').disabled).toBe(true);
    expect(removeParentButton(h.root, 'p').getAttribute('data-loading')).toBe('false');
    expect(removeChildButton(h.root, 'ch').getAttribute('data-loading')).toBe('false');

    expect(panelButton(h.root, 'Edit').disabled).toBe(false);
    expect(panelButton(h.root, 'Close').disabled).toBe(false);
    expect(assigneeTrigger(h.root).disabled).toBe(false);
    expect(assigneeButton(h.root, 'Unassign').disabled).toBe(false);
    expect(commentButton(h.root, 'Send').disabled).toBe(false);
    columnNode(h.root, 'todo')
      .querySelector<HTMLButtonElement>('.board-column-header button')
      ?.click();
    expect(h.root.querySelector('.board-card-form')).not.toBeNull();
    keydown(h.root, 'Escape');
    expect(h.root.querySelector('.board-card-form')).toBeNull();

    const transfer = dragStub();
    cardNode(h.root, 'b').dispatchEvent(dragEvent('dragstart', transfer));
    const over = dragEvent('dragover', transfer);
    columnNode(h.root, 'ready').dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);

    // holdsDrafts prevents card switch and Escape while dependencyBusy !== null.
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');
    keydown(h.root, 'Escape');
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    // Cycle rejection renders error and releases holdsDrafts so switching + Escape work again.
    gateAt(h.linkGates, 0).reject(
      new Error('Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)'),
    );
    await settle();
    expect(dependencyErrorText(h.root)).toBe(
      'Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)',
    );
    expect(addParentTrigger(h.root).disabled).toBe(false);

    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');
    keydown(h.root, 'Escape');
    expect(panel(h.root)).toBeNull();

    // Parent Remove sets data-loading="true" only on that button.
    cardNode(h.root, 'a').click();
    removeParentButton(h.root, 'p').click();
    expect(h.unlinkCalls).toEqual([{ childId: 'a', parentId: 'p' }]);
    expect(removeParentButton(h.root, 'p').getAttribute('data-loading')).toBe('true');
    expect(removeChildButton(h.root, 'ch').getAttribute('data-loading')).toBe('false');
    expect(addParentTrigger(h.root).disabled).toBe(true);
    gateAt(h.unlinkGates, 0).reject(7);
    await settle();
    expect(dependencyErrorText(h.root)).toBe('7');

    // Child Remove calls onUnlinkCardParent(childId, cardId) and sets data-loading="true" only on that child button.
    removeChildButton(h.root, 'ch').click();
    expect(h.unlinkCalls).toEqual([
      { childId: 'a', parentId: 'p' },
      { childId: 'ch', parentId: 'a' },
    ]);
    expect(removeChildButton(h.root, 'ch').getAttribute('data-loading')).toBe('true');
    expect(removeParentButton(h.root, 'p').getAttribute('data-loading')).toBe('false');
    gateAt(h.unlinkGates, 1).reject(new Error('boom'));
    await settle();
    expect(dependencyErrorText(h.root)).toBe('boom');
  });

  test('dependencyError and dependencyBusy survive Edit and same-board reload, ignore stale detailId, clear on Close/removal/load-error, and drop cascaded move prompts', async () => {
    // 1. Survives Edit -> Save fail -> Cancel, clearing detail.error while keeping dependencyError/dependencyBusy.
    const hEdit = setup(boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')));
    cardNode(hEdit.root, 'a').click();
    pickAddParent(hEdit.root, 'b');
    panelButton(hEdit.root, 'Edit').click();
    setField(panelField(hEdit.root, 'Title'), '');
    panelButton(hEdit.root, 'Save').click();
    gateAt(hEdit.editGates, 0).reject(new Error('Card title is required'));
    await settle();
    expect(panel(hEdit.root)?.querySelector('.card-detail-error')?.textContent).toBe(
      'Card title is required',
    );
    gateAt(hEdit.linkGates, 0).reject(new Error('link failed in edit'));
    await settle();
    panelButton(hEdit.root, 'Cancel').click();
    expect(dependencyErrorText(hEdit.root)).toBe('link failed in edit');
    panelButton(hEdit.root, 'Edit').click();
    expect(panel(hEdit.root)?.querySelector('.card-detail-error')).toBeNull();
    panelButton(hEdit.root, 'Cancel').click();
    expect(dependencyErrorText(hEdit.root)).toBe('link failed in edit');

    // 2. Preserves dependencyBusy on same-board reload and clears on Close / next command / card removal.
    const hClose = setup(boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')));
    cardNode(hClose.root, 'a').click();
    pickAddParent(hClose.root, 'b');
    hClose.renderer.renderBoard(
      boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')),
      hClose.handlers,
    );
    expect(addParentTrigger(hClose.root).disabled).toBe(true);
    panelButton(hClose.root, 'Close').click();
    cardNode(hClose.root, 'a').click();
    expect(addParentTrigger(hClose.root).disabled).toBe(false);
    expect(dependencyErrorText(hClose.root)).toBeNull();
    gateAt(hClose.linkGates, 0).reject(new Error('stale reject'));
    await settle();
    expect(dependencyErrorText(hClose.root)).toBeNull();

    // 3. Removal & load errors clear dependency state and resolve repaints saved board over error screen.
    for (const dropFn of [
      (r: SurfaceRenderer) => r.renderError('load boom', NO_RETRY),
      (r: SurfaceRenderer) => r.clear(),
    ]) {
      const hErr = setup(boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')));
      cardNode(hErr.root, 'a').click();
      pickAddParent(hErr.root, 'b');
      dropFn(hErr.renderer);
      expect(panel(hErr.root)).toBeNull();
      gateAt(hErr.linkGates, 0).resolve(
        boardOf(
          seedCard('a', 'todo', 'A', undefined, undefined, ['b']),
          seedCard('b', 'todo', 'B'),
        ),
      );
      await settle();
      expect(hErr.root.querySelector('.board-columns')).not.toBeNull();
      expect(panel(hErr.root)).toBeNull();
      cardNode(hErr.root, 'a').click();
      expect(parentDependencyItems(hErr.root).map((n) => n.dataset.dependencyId)).toEqual(['b']);
      expect(dependencyErrorText(hErr.root)).toBeNull();
    }

    const hRemoved = setup(boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')));
    cardNode(hRemoved.root, 'a').click();
    pickAddParent(hRemoved.root, 'b');
    hRemoved.renderer.renderBoard(boardOf(seedCard('b', 'todo', 'B')), hRemoved.handlers);
    expect(panel(hRemoved.root)).toBeNull();
    gateAt(hRemoved.linkGates, 0).reject(new Error('removed err'));
    await settle();
    hRemoved.renderer.renderBoard(
      boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')),
      hRemoved.handlers,
    );
    cardNode(hRemoved.root, 'a').click();
    expect(dependencyErrorText(hRemoved.root)).toBeNull();

    // 4. Create form draft survives link/unlink; open parent does not change child column.
    const hPrompt = setup(
      boardOf(seedCard('a', 'ready', 'A'), seedCard('p', 'todo', 'P'), seedCard('u', 'todo', 'U')),
    );
    columnNode(hPrompt.root, 'todo')
      .querySelector<HTMLButtonElement>('.board-column-header button')
      ?.click();
    setField(
      hPrompt.root.querySelector<HTMLInputElement>('.board-card-form input') as HTMLInputElement,
      'Draft',
    );

    cardNode(hPrompt.root, 'a').click();
    pickAddParent(hPrompt.root, 'p');
    gateAt(hPrompt.linkGates, 0).resolve(
      boardOf(
        seedCard('a', 'ready', 'A', undefined, undefined, ['p']),
        seedCard('p', 'todo', 'P'),
        seedCard('u', 'todo', 'U'),
      ),
    );
    await settle();
    expect(hPrompt.root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe(
      'Draft',
    );
    expect(parentDependencyItems(hPrompt.root).map((n) => n.dataset.dependencyId)).toEqual(['p']);

    removeParentButton(hPrompt.root, 'p').click();
    gateAt(hPrompt.unlinkGates, 0).resolve(
      boardOf(seedCard('a', 'ready', 'A'), seedCard('p', 'todo', 'P'), seedCard('u', 'todo', 'U')),
    );
    await settle();
    expect(parentDependencyItems(hPrompt.root)).toHaveLength(0);
    expect(hPrompt.root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe(
      'Draft',
    );
  });

  test('setProjects preserves .card-dependencies DOM node, moveCard cascade repaints children, and two mounted surfaces preserve filters', async () => {
    const h = setup(boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B')));
    cardNode(h.root, 'a').click();
    const depEl = dependencySection(h.root);
    h.renderer.setProjects({
      status: 'ready',
      projects: [P1, { id: 'p2', name: 'Two', directory: '/2' }],
    });
    expect(dependencySection(h.root)).toBe(depEl);

    // Large board still links through the service (no live 64 KiB reject).
    const filler = 'x'.repeat(GUEST_STORAGE_VALUE_BYTES - 300);
    const overStore = new Map<string, JsonValue>([
      [
        BOARD_STORAGE_KEY,
        serializeBoardState(boardOf(seedCard('big', 'todo', filler), seedCard('p', 'todo', 'P'))),
      ],
    ]);
    const overHost = fakeHost(overStore);
    const overMount = await mountBoard(overHost, counterDeps());
    cardNode(overMount.root, 'big').click();
    pickAddParent(overMount.root, 'p');
    await settle();
    expect(overHost.setCalls).toBe(0);
    expect(dependencyErrorText(overMount.root)).toBeNull();
    expect(overHost.serviceBoard()?.tasks.find((task) => task.id === 'big')?.parentIds).toEqual([
      'p',
    ]);

    // Shared service document between panel and page with active filters and moveCard cascade.
    const initial = boardWithFilters(
      { search: 'Child' },
      seedCard('p', 'todo', 'Parent'),
      seedCard('c', 'todo', 'Child'),
    );
    const shared = new Map<string, JsonValue>([[BOARD_STORAGE_KEY, serializeBoardState(initial)]]);
    const sharedService = { document: undefined as string | undefined, idCounter: 0 };
    const panelHost = fakeHost(shared, [], { shared: sharedService });
    const pageHost = fakeHost(shared, [], { shared: sharedService });
    const panelSurface = await mountBoard(panelHost, counterDeps());
    const pageSurface = await mountBoard(pageHost, counterDeps());

    cardNode(panelSurface.root, 'c').click();
    pickAddParent(panelSurface.root, 'p');
    await settle();
    expect(parentDependencyItems(panelSurface.root).map((n) => n.dataset.dependencyId)).toEqual([
      'p',
    ]);

    // Acting surface links c->p; parent close/reopen does not cascade children between ready and todo.
    const blockedClose = boardOf(
      seedCard('p', 'todo', 'Parent'),
      seedCard('c', 'todo', 'Child', undefined, undefined, ['p']),
    );
    const blockedHost = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(blockedClose)]]));
    const blockedMount = await mountBoard(blockedHost, counterDeps());
    const blockedStub = dragStub();
    cardNode(blockedMount.root, 'p').dispatchEvent(dragEvent('dragstart', blockedStub));
    columnNode(blockedMount.root, 'done').dispatchEvent(dragEvent('drop', blockedStub));
    expect(completePrompt(blockedMount.root)).toBeNull();
    expect(
      blockedMount.root.querySelector(
        'section[data-column-id="todo"] div.board-card[data-card-id="c"]',
      ),
    ).not.toBeNull();

    const visBoard = boardOf(
      seedCard('p', 'done', 'Parent'),
      seedCard('c', 'ready', 'Child', undefined, undefined, ['p']),
    );
    const cascadeHost = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(visBoard)]]));
    const cascadeMount = await mountBoard(cascadeHost, counterDeps());
    const stub = dragStub();
    cardNode(cascadeMount.root, 'p').dispatchEvent(dragEvent('dragstart', stub));
    columnNode(cascadeMount.root, 'todo').dispatchEvent(dragEvent('drop', stub));
    await settle();
    expect(
      cascadeMount.root.querySelector(
        'section[data-column-id="ready"] div.board-card[data-card-id="c"]',
      ),
    ).not.toBeNull();
    expect(
      cascadeMount.root.querySelector(
        'section[data-column-id="todo"] div.board-card[data-card-id="c"]',
      ),
    ).toBeNull();

    await pageSurface.ready(pageHost.host);
    cardNode(pageSurface.root, 'c').click();
    expect(parentDependencyItems(pageSurface.root).map((n) => n.dataset.dependencyId)).toEqual([
      'p',
    ]);
    expect(deserializeBoardState(shared.get(BOARD_STORAGE_KEY)).filters).toEqual({
      search: 'Child',
    });
  });

  test('disposes dependency handles cleanly across teardown paths and makes zero focus/scroll calls on non-popup paths', async () => {
    const addSpy = spyOn(window, 'addEventListener');
    const removeSpy = spyOn(window, 'removeEventListener');
    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      const watchClickRemoval = (button: HTMLButtonElement) => {
        let removals = 0;
        const orig = button.removeEventListener.bind(button);
        button.removeEventListener = ((
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | EventListenerOptions,
        ) => {
          if (type === 'click') removals += 1;
          return orig(type, listener, options);
        }) as typeof button.removeEventListener;
        return () => ({ removals, connected: button.isConnected });
      };

      const board = boardOf(
        seedCard('p', 'done', 'P'),
        seedCard('a', 'todo', 'A', undefined, undefined, ['p']),
        seedCard('b', 'todo', 'B'),
      );
      const h = setup(board);
      cardNode(h.root, 'a').click();

      const watchRemoveBtn = watchClickRemoval(removeParentButton(h.root, 'p'));
      panelButton(h.root, 'Edit').click();
      expect(watchRemoveBtn()).toEqual({ removals: 1, connected: false });
      panelButton(h.root, 'Cancel').click();

      const watchClearBtn = watchClickRemoval(removeParentButton(h.root, 'p'));
      openAddParent(h.root);
      h.renderer.clear();
      expect(watchClearBtn()).toEqual({ removals: 1, connected: false });

      // Non-popup focus/scrollIntoView safety: painting detail, Remove click, busy paint, resolve, reject, setProjects.
      const anchor = document.createElement('button');
      anchor.textContent = 'anchor';
      document.body.append(anchor);
      anchor.focus();
      let focusAtLink = -1;
      let scrollAtLink = -1;
      const hFocus = setup(board, {
        onLink: () => {
          focusAtLink = focusSpy.mock.calls.length;
          scrollAtLink = scrollSpy.mock.calls.length;
        },
      });
      focusSpy.mockClear();
      scrollSpy.mockClear();

      cardNode(hFocus.root, 'a').click();
      expect(focusSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      focusSpy.mockClear();
      scrollSpy.mockClear();

      removeParentButton(hFocus.root, 'p').click();
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      gateAt(hFocus.unlinkGates, 0).reject(new Error('err'));
      await settle();
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);

      // Select link: after onChange fires, busy paint and resolve add 0 focus/scrollIntoView calls.
      pickAddParent(hFocus.root, 'b');
      expect(focusAtLink).toBeGreaterThanOrEqual(0);
      expect(focusSpy.mock.calls.length).toBe(focusAtLink);
      expect(scrollSpy.mock.calls.length).toBe(scrollAtLink);
      gateAt(hFocus.linkGates, 0).resolve(
        boardOf(
          seedCard('p', 'done', 'P'),
          seedCard('a', 'todo', 'A', undefined, undefined, ['p', 'b']),
          seedCard('b', 'todo', 'B'),
        ),
      );
      await settle();
      expect(focusSpy.mock.calls.length).toBe(focusAtLink);
      expect(scrollSpy.mock.calls.length).toBe(scrollAtLink);

      hFocus.renderer.clear();

      const addedResize = addSpy.mock.calls.filter(([t]) => t === 'resize').length;
      const removedResize = removeSpy.mock.calls.filter(([t]) => t === 'resize').length;
      const addedScroll = addSpy.mock.calls.filter(([t]) => t === 'scroll').length;
      const removedScroll = removeSpy.mock.calls.filter(([t]) => t === 'scroll').length;
      expect(addedResize).toBeGreaterThan(0);
      expect(removedResize).toBe(addedResize);
      expect(addedScroll).toBeGreaterThan(0);
      expect(removedScroll).toBe(addedScroll);
    } finally {
      addSpy.mockRestore();
      removeSpy.mockRestore();
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }
  });
});
