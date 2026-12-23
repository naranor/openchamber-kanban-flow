import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import {
  type BoardState,
  setBoardFilters,
  type SetBoardFiltersInput,
  type TaskCard,
} from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  ALL_ZERO_HEADINGS,
  headings,
  inputEvent,
  installDom,
  NO_RETRY,
  openBoardSettings,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
  ZERO_HEADINGS,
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
  cardNode,
  clearAssigneeFilterViaSelect,
  columnNode,
  completePrompt,
  filterAssigneeOptionLabels,
  filterAssigneeTrigger,
  filterAssigneeTriggerText,
  filterCurrentText,
  filterErrorText,
  filterHostErrorText,
  filterSection,
  keydown,
  mountBoard,
  movePrompt,
  openFilterAssignee,
  panelButton,
  panelField,
  pickFilterAssignee,
  blurSearch,
  searchClearButton,
  searchInput,
  setField,
  setSearch,
  showArchivedSwitch,
} from './support/panel.ts';

beforeAll(installDom);

const PROJECT_1 = { id: 'p1', name: 'App', directory: '/app' };
const PROJECT_2 = { id: 'p2', name: 'Docs', directory: '/docs' };

describe('board filters static layout and projections', () => {
  test('mounts section.board-filters first before nav.board-switcher and .board-columns and clears on clear/renderError', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');

    expect(filterSection(root)).toBeNull();
    renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
    expect(filterSection(root)).toBeNull();

    renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);

    const section = filterSection(root);
    expect(section).not.toBeNull();
    expect([...root.children].map((node) => node.className)).toEqual([
      'board-header',
      'board-filters',
      'board-switcher',
      'board-dispatch-idle',
      'board-columns',
    ]);
    expect([...(section?.children ?? [])].map((node) => node.className)).toEqual([
      'board-filters-controls',
      'board-filters-messages',
      'board-chrome-dialog board-settings-dialog',
    ]);
    expect(
      [...(section?.querySelector('.board-filters-controls')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual([
      'board-filters-search',
      'board-filters-assignee',
      'board-filters-tenant',
      'board-filters-clear-slot board-filters-clear-slot--toolbar',
    ]);
    expect(section?.querySelector('details.board-filters-disclosure')).toBeNull();
    expect(
      section?.querySelector('.board-filters-controls > .board-filters-search'),
    ).not.toBeNull();
    expect(
      section?.querySelector(
        '.board-filters-clear-slot--toolbar.board-filters-clear-slot--visible',
      ),
    ).toBeNull();
    expect(
      section?.querySelector('.board-filters-controls .board-filters-auto-decompose'),
    ).toBeNull();
    expect(section?.querySelector('dialog.board-settings-dialog')?.hasAttribute('open')).toBe(
      false,
    );
    expect(
      section?.querySelector('dialog.board-settings-dialog .board-settings-show-archived'),
    ).not.toBeNull();
    expect(
      section?.querySelector('dialog.board-settings-dialog .board-filters-auto-decompose'),
    ).toBeNull();
    expect(
      section?.querySelector('dialog.board-settings-dialog section.board-dispatcher-settings'),
    ).not.toBeNull();
    openBoardSettings(root);
    expect(section?.querySelector('dialog.board-settings-dialog')?.hasAttribute('open')).toBe(true);
    expect(searchInput(root).value).toBe('');
    expect(searchInput(root).getAttribute('aria-label')).toBe('Search');
    expect(
      section?.querySelector('.board-filters-assignee .oc-sdk-field-label')?.hasAttribute('hidden'),
    ).toBe(true);
    expect(
      section?.querySelector('.board-filters-tenant .oc-sdk-field-label')?.hasAttribute('hidden'),
    ).toBe(true);
    expect(showArchivedSwitch(root).getAttribute('aria-checked')).toBe('false');
    expect(filterErrorText(root)).toBeNull();

    cardNode(root, 'a').click();
    expect(root.querySelector('section.card-assignee .oc-sdk-field-label')?.textContent).toBe(
      'Assignee',
    );

    renderer.renderError('load boom', NO_RETRY);
    expect(filterSection(root)).toBeNull();

    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    expect(filterSection(root)).not.toBeNull();
    renderer.clear();
    expect(root.innerHTML).toBe('');
    expect(filterSection(root)).toBeNull();
  });

  test('project and search filters show Clear filters in the toolbar row', () => {
    const projectRoot = rootWithId();
    const projectRenderer = new SurfaceRenderer(projectRoot, 'page');
    projectRenderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
    projectRenderer.renderBoard(
      boardWithFilters(
        { assigneeProjectId: 'p1' },
        seedCard('a', 'todo', 'Alpha', undefined, 'p1'),
      ),
      UNUSED_HANDLERS,
    );
    const projectClear = projectRoot.querySelector('button.board-filters-clear');
    expect(projectClear?.textContent).toBe('Clear filters');
    expect(projectClear?.closest('.board-filters-clear-slot--toolbar')).not.toBeNull();

    const searchRoot = rootWithId();
    const searchRenderer = new SurfaceRenderer(searchRoot, 'page');
    searchRenderer.renderBoard(
      boardWithFilters({ search: 'alp' }, seedCard('a', 'todo', 'Alpha')),
      UNUSED_HANDLERS,
    );
    expect(searchInput(searchRoot).value).toBe('alp');
    const searchClear = searchRoot.querySelector('button.board-filters-clear');
    expect(searchClear?.textContent).toBe('Clear filters');
    expect(
      [...(searchRoot.querySelector('.board-filters-controls')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual([
      'board-filters-search',
      'board-filters-assignee',
      'board-filters-tenant',
      'board-filters-clear-slot board-filters-clear-slot--toolbar board-filters-clear-slot--visible',
    ]);
  });

  test('paints header then filters then switcher then columns on each board paint', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {});
    const order = (): string[] =>
      [...root.children].slice(0, 5).map((node) => node.className.split(' ')[0] ?? '');

    renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    expect(order()).toEqual([
      'board-header',
      'board-filters',
      'board-switcher',
      'board-dispatch-idle',
      'board-columns',
    ]);

    renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    expect(order()).toEqual([
      'board-header',
      'board-filters',
      'board-switcher',
      'board-dispatch-idle',
      'board-columns',
    ]);
  });

  test('displays all five select placeholders, verbatim options, disabled state, Clear assignee, current-id note, and host notes', () => {
    const loadingRoot = rootWithId();
    const loadingRenderer = new SurfaceRenderer(loadingRoot, 'page');
    loadingRenderer.setProjects({ status: 'loading', projects: [] });
    loadingRenderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    expect(filterAssigneeTriggerText(loadingRoot)).toBe('Loading projects...');
    expect(filterAssigneeTrigger(loadingRoot).disabled).toBe(true);
    expect(loadingRoot.querySelector('section.board-filters .board-filters-status')).toBeNull();
    expect(filterHostErrorText(loadingRoot)).toBeNull();

    const errorEmptyRoot = rootWithId();
    const errorEmptyRenderer = new SurfaceRenderer(errorEmptyRoot, 'page');
    errorEmptyRenderer.setProjects({
      status: 'error',
      projects: [],
      message: 'Projects failed',
    });
    errorEmptyRenderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    expect(filterAssigneeTriggerText(errorEmptyRoot)).toBe('Projects unavailable');
    expect(filterAssigneeTrigger(errorEmptyRoot).disabled).toBe(true);
    expect(filterHostErrorText(errorEmptyRoot)).toBe('Projects failed');
    expect([...(filterSection(errorEmptyRoot)?.children ?? [])].map((n) => n.className)).toEqual([
      'board-filters-controls',
      'board-filters-messages',
      'board-chrome-dialog board-settings-dialog',
    ]);

    const readyEmptyRoot = rootWithId();
    const readyEmptyRenderer = new SurfaceRenderer(readyEmptyRoot, 'page');
    readyEmptyRenderer.setProjects({ status: 'ready', projects: [] });
    readyEmptyRenderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    expect(filterAssigneeTriggerText(readyEmptyRoot)).toBe('No projects available');
    expect(filterAssigneeTrigger(readyEmptyRoot).disabled).toBe(true);

    const readyRoot = rootWithId();
    const readyRenderer = new SurfaceRenderer(readyRoot, 'page');
    readyRenderer.setProjects({ status: 'ready', projects: [PROJECT_1, PROJECT_2] });
    readyRenderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    expect(filterAssigneeTriggerText(readyRoot)).toBe('All projects');
    expect(filterAssigneeTrigger(readyRoot).disabled).toBe(false);
    openFilterAssignee(readyRoot);
    expect(filterAssigneeOptionLabels(readyRoot)).toEqual(['All projects', 'App', 'Docs']);

    const missingRoot = rootWithId();
    const missingRenderer = new SurfaceRenderer(missingRoot, 'page');
    missingRenderer.setProjects({
      status: 'error',
      projects: [PROJECT_1],
      message: 'Refresh failed',
    });
    missingRenderer.renderBoard(
      boardWithFilters({ assigneeProjectId: 'missing' }),
      UNUSED_HANDLERS,
    );
    expect(filterAssigneeTriggerText(missingRoot)).toBe('missing');
    expect(filterAssigneeTrigger(missingRoot).disabled).toBe(false);
    expect(filterCurrentText(missingRoot)).toBe('Filtered project: missing');
    expect(filterHostErrorText(missingRoot)).toBe('Refresh failed');
    expect([...(filterSection(missingRoot)?.children ?? [])].map((n) => n.className)).toEqual([
      'board-filters-controls',
      'board-filters-messages',
      'board-chrome-dialog board-settings-dialog',
    ]);

    const loadingRetainedRoot = rootWithId();
    const loadingRetainedRenderer = new SurfaceRenderer(loadingRetainedRoot, 'page');
    loadingRetainedRenderer.setProjects({
      status: 'loading',
      projects: [
        { id: 'dup', name: '', directory: '/dup1' },
        { id: 'dup', name: 'Second', directory: '/dup2' },
      ],
    });
    loadingRetainedRenderer.renderBoard(
      boardWithFilters({ assigneeProjectId: 'missing', showArchived: true }),
      UNUSED_HANDLERS,
    );
    expect(
      loadingRetainedRoot.querySelector('section.board-filters .board-filters-status')?.textContent,
    ).toBe('Loading projects...');
    expect(showArchivedSwitch(loadingRetainedRoot).getAttribute('aria-checked')).toBe('true');
    openFilterAssignee(loadingRetainedRoot);
    expect(filterAssigneeOptionLabels(loadingRetainedRoot)).toEqual([
      'All projects',
      '',
      'Second',
      'missing',
    ]);
  });

  test('projects 7 vs 8 columns, visible counts, title and raw Markdown description search without comment match', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const matchingByTitle = {
      ...seedCard('a', 'todo', 'Fix [Needle](https://a.test)', undefined, 'p1'),
      priority: 1,
      description: 'Plain body',
    };
    const matchingByMarkdown = {
      ...seedCard('b', 'todo', 'Other', undefined, 'p2'),
      priority: 2,
      description: 'See **needle** link [text](https://needle.example)',
    };
    const matchingOnlyComment = {
      ...seedCard('c', 'todo', 'Silent'),
      description: 'No match',
      comments: [
        {
          author: 'Ann',
          authorKind: 'human' as const,
          text: 'needle inside comment',
          createdAtIso: '2026-12-04T00:01:00.000Z',
        },
      ],
    };
    const archivedMatch = {
      ...seedCard('d', 'archived', 'Archived needle', undefined, 'p1'),
      description: 'Done [ref](https://needle.example)',
    };

    renderer.setProjects({ status: 'ready', projects: [PROJECT_1, PROJECT_2] });
    renderer.renderBoard(
      boardOf(matchingByTitle, matchingByMarkdown, matchingOnlyComment, archivedMatch),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual([
      'Triage 0',
      'To Do 3',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 0',
    ]);
    expect(root.querySelectorAll('nav.board-switcher button')).toHaveLength(7);

    renderer.renderBoard(
      boardWithFilters(
        { search: 'NEEDLE' },
        matchingByTitle,
        matchingByMarkdown,
        matchingOnlyComment,
        archivedMatch,
      ),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual([
      'Triage 0',
      'To Do 2',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 0',
    ]);
    expect(
      [...columnNode(root, 'todo').querySelectorAll('.board-card')].map((n) =>
        n.getAttribute('data-card-id'),
      ),
    ).toEqual(['a', 'b']);

    renderer.renderBoard(
      boardWithFilters(
        { search: 'https://needle.example', showArchived: true },
        matchingByTitle,
        matchingByMarkdown,
        matchingOnlyComment,
        archivedMatch,
      ),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual([
      'Triage 0',
      'To Do 1',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 0',
      'Archived 1',
    ]);
    expect(root.querySelectorAll('nav.board-switcher button')).toHaveLength(8);

    renderer.renderBoard(
      boardWithFilters(
        { search: 'nothing', showArchived: true },
        matchingByTitle,
        matchingByMarkdown,
        matchingOnlyComment,
        archivedMatch,
      ),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual(ALL_ZERO_HEADINGS);

    renderer.renderBoard(boardWithFilters({ search: 'nothing' }, matchingByTitle), UNUSED_HANDLERS);
    expect(headings(root)).toEqual(ZERO_HEADINGS);
  });

  test('drops non-busy archived create form, keeps detail open when card hidden, and migrates move prompt', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(
      boardWithFilters({ showArchived: true }, seedCard('a', 'todo', 'Alpha')),
      UNUSED_HANDLERS,
    );

    const archivedPlus = columnNode(root, 'archived').querySelector<HTMLButtonElement>(
      '.board-column-header button',
    );
    archivedPlus?.click();
    expect(root.querySelector('.board-card-form')).not.toBeNull();

    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
    expect(root.querySelector('.board-card-form')).toBeNull();

    cardNode(root, 'a').click();
    panelButton(root, 'Move to Archived').click();
    expect(movePrompt(root)?.parentElement === root).toBe(true);
    expect([...root.children].map((node) => node.className)).toEqual([
      'board-header',
      'board-filters',
      'board-switcher',
      'board-dispatch-idle',
      'board-columns',
      'card-move',
      'card-detail',
    ]);

    renderer.renderBoard(
      boardWithFilters({ search: 'other' }, seedCard('a', 'todo', 'Alpha')),
      UNUSED_HANDLERS,
    );
    expect(root.querySelector('section.card-detail')).not.toBeNull();
    expect(root.querySelector('.board-columns .board-card')).toBeNull();
    expect(movePrompt(root)?.parentElement === root).toBe(true);

    renderer.renderBoard(
      boardWithFilters({ search: 'other', showArchived: true }, seedCard('a', 'todo', 'Alpha')),
      UNUSED_HANDLERS,
    );
    expect(movePrompt(root)?.parentElement === columnNode(root, 'archived')).toBe(true);
  });
});

interface InteractiveHarness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly filterCalls: SetBoardFiltersInput[];
  readonly filterGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly moveGates: Array<Deferred<BoardState>>;
}

function setupInteractive(
  initial: BoardState,
  projects: readonly { id: string; name: string; directory: string }[] = [PROJECT_1, PROJECT_2],
): InteractiveHarness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const filterCalls: SetBoardFiltersInput[] = [];
  const filterGates: Array<Deferred<BoardState>> = [];
  const createGates: Array<Deferred<BoardState>> = [];
  const moveGates: Array<Deferred<BoardState>> = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
    gates.push(gate);
    return gate.promise;
  };
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onMoveCard: () => hold(moveGates),
    onSetBoardFilters: (input) => {
      filterCalls.push(input);
      return hold(filterGates);
    },
  };
  renderer.setProjects({ status: 'ready', projects });
  renderer.renderBoard(initial, handlers);
  return { root, renderer, handlers, filterCalls, filterGates, createGates, moveGates };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const found = gates[index];
  if (found === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return found;
}

function cardIds(root: HTMLElement, columnId: string): Array<string | null> {
  return [...root.querySelectorAll(`section[data-column-id="${columnId}"] div.board-card`)].map(
    (node) => node.getAttribute('data-card-id'),
  );
}

describe('board filters interactive async lifecycle', () => {
  test('Clear filters resets search, project, and tenant and leaves archived and dispatcher', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const filterCalls: SetBoardFiltersInput[] = [];
    let dispatcherCalls = 0;
    const board = {
      ...boardWithFilters(
        {
          search: 'needle',
          assigneeProjectId: 'p1',
          tenant: 'acme',
          showArchived: true,
        },
        { ...seedCard('a', 'todo', 'needle card', undefined, 'p1'), tenant: 'acme' },
      ),
      autoDecompose: true as const,
      maxConcurrentRunning: 2,
    };
    renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
    renderer.renderBoard(board, {
      ...UNUSED_HANDLERS,
      onSetBoardFilters: (input) => {
        filterCalls.push(input);
        return Promise.resolve(setBoardFilters(board, input));
      },
      onSetBoardDispatcherSettings: () => {
        dispatcherCalls += 1;
        return Promise.resolve(board);
      },
    });

    root.querySelector<HTMLButtonElement>('button.board-filters-clear')?.click();
    await settle();

    expect(filterCalls).toEqual([
      {
        search: '',
        assigneeProjectId: null,
        tenant: null,
      },
    ]);
    expect(dispatcherCalls).toBe(0);
    expect(searchInput(root).value).toBe('');
    expect(showArchivedSwitch(root).getAttribute('aria-checked')).toBe('true');
    expect(
      root.querySelector('dialog.board-settings-dialog .board-filters-auto-decompose'),
    ).toBeNull();
    const dispatcherField = [
      ...root.querySelectorAll('section.board-dispatcher-settings label.oc-sdk-field'),
    ].find(
      (node) => node.querySelector('.oc-sdk-field-label')?.textContent === 'Max concurrent running',
    );
    expect(dispatcherField?.querySelector('input')?.value).toBe('2');
  });

  test('search rejection announces an alert and keeps the draft', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), {
      ...UNUSED_HANDLERS,
      onSetBoardFilters: () => Promise.reject(new Error('search boom')),
    });
    setSearch(root, 'alp');
    blurSearch(root);
    await settle();
    const error = root.querySelector('div.board-filters-error');
    expect(error?.getAttribute('role')).toBe('alert');
    expect(error?.textContent).toContain('search boom');
    expect(searchInput(root).value).toBe('alp');
  });

  test('typing search keeps the open dispatcher settings nodes and draft', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const gates: Array<Deferred<BoardState>> = [];
    renderer.renderBoard(
      { ...boardOf(seedCard('a', 'todo')), maxConcurrentRunning: 2 },
      {
        ...UNUSED_HANDLERS,
        onSetBoardFilters: () => {
          const gate = deferred<BoardState>();
          gates.push(gate);
          return gate.promise;
        },
      },
    );
    openBoardSettings(root);
    const section = root.querySelector('section.board-dispatcher-settings');
    if (section === null) {
      throw new Error('dispatcher settings missing');
    }
    const inputs = [...section.querySelectorAll('input')];
    const maxField = [...section.querySelectorAll('label.oc-sdk-field')].find(
      (label) =>
        label.querySelector('.oc-sdk-field-label')?.textContent === 'Max concurrent running',
    );
    const input = maxField?.querySelector('input');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('max concurrent field missing');
    }
    input.value = '7';
    input.dispatchEvent(inputEvent());
    setSearch(root, 'q');
    expect(root.querySelector('section.board-dispatcher-settings')).toBe(section);
    expect([...section.querySelectorAll('input')]).toEqual(inputs);
    expect(input.value).toBe('7');
  });

  test('search keystrokes update the draft and persist only on blur', async () => {
    const alpha = seedCard('a', 'todo', 'Alpha');
    const h = setupInteractive(boardOf(alpha, seedCard('b', 'todo', 'Beta')));
    setSearch(h.root, 'ab');
    expect(searchInput(h.root).value).toBe('ab');
    expect(h.filterCalls).toEqual([]);
    expect(cardIds(h.root, 'todo')).toEqual(['a', 'b']);
    blurSearch(h.root);
    expect(h.filterCalls).toEqual([{ search: 'ab' }]);
  });

  test('typing Search keeps the same input element, active focus, and caret selection across sync and repaint', async () => {
    const alpha = seedCard('a', 'todo', 'Alpha');
    const beta = seedCard('b', 'todo', 'Beta');
    const h = setupInteractive(boardOf(alpha, beta));
    const input = searchInput(h.root);
    input.focus();
    input.value = 'alp';
    input.setSelectionRange(1, 3);
    input.dispatchEvent(new window.Event('input'));

    expect(h.filterCalls).toEqual([]);
    expect(searchInput(h.root) === input).toBe(true);
    expect(document.activeElement === input).toBe(true);
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(3);
    blurSearch(h.root);
    expect(h.filterCalls).toEqual([{ search: 'alp' }]);
    expect(searchInput(h.root) === input).toBe(true);
    expect(document.activeElement === input).toBe(true);
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(3);

    gateAt(h.filterGates, 0).resolve(boardWithFilters({ search: 'alp' }, alpha, beta));
    await settle();

    expect(searchInput(h.root) === input).toBe(true);
    expect(document.activeElement === input).toBe(true);
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(3);
    expect(cardIds(h.root, 'todo')).toEqual(['a']);
  });

  test('out-of-order search responses keep latest draft/error on stale resolve and clear on latest resolve', async () => {
    const aCard = seedCard('a', 'todo', 'A match');
    const abCard = seedCard('b', 'todo', 'AB match');
    const h = setupInteractive(boardOf(aCard, abCard));

    setSearch(h.root, 'a');
    blurSearch(h.root);
    setSearch(h.root, 'ab');
    blurSearch(h.root);
    expect(h.filterCalls).toEqual([{ search: 'a' }, { search: 'ab' }]);

    gateAt(h.filterGates, 1).reject(new Error('err'));
    await settle();
    expect(filterErrorText(h.root)).toBe('err');
    expect(searchInput(h.root).value).toBe('ab');

    gateAt(h.filterGates, 0).resolve(boardWithFilters({ search: 'a' }, aCard, abCard));
    await settle();
    expect(searchInput(h.root).value).toBe('ab');
    expect(filterErrorText(h.root)).toBe('err');
    expect(cardIds(h.root, 'todo')).toEqual(['a', 'b']);

    const h2 = setupInteractive(boardOf(aCard, abCard));
    setSearch(h2.root, 'a');
    blurSearch(h2.root);
    setSearch(h2.root, 'ab');
    blurSearch(h2.root);
    gateAt(h2.filterGates, 0).resolve(boardWithFilters({ search: 'a' }, aCard, abCard));
    await settle();
    expect(searchInput(h2.root).value).toBe('ab');
    expect(cardIds(h2.root, 'todo')).toEqual(['a', 'b']);

    gateAt(h2.filterGates, 1).resolve(boardWithFilters({ search: 'ab' }, aCard, abCard));
    await settle();
    expect(searchInput(h2.root).value).toBe('ab');
    expect(filterErrorText(h2.root)).toBeNull();
    expect(cardIds(h2.root, 'todo')).toEqual(['b']);
  });

  test('in-flight and errored Search drafts survive unrelated repaints and reset on clear or renderError', async () => {
    const alpha = seedCard('a', 'todo', 'Alpha');
    const other = seedCard('b', 'todo', 'Other');
    const h = setupInteractive(boardOf(alpha, other));

    setSearch(h.root, 'alpha');
    blurSearch(h.root);
    h.renderer.renderBoard(boardOf(alpha, other), h.handlers);
    expect(searchInput(h.root).value).toBe('alpha');
    expect(cardIds(h.root, 'todo')).toEqual(['a', 'b']);

    h.root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="ready"] .board-column-header button',
      )
      ?.click();
    const createInput = h.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (createInput) {
      createInput.value = 'New';
      createInput.dispatchEvent(new window.Event('input'));
    }
    const createButton = [
      ...h.root.querySelectorAll<HTMLButtonElement>('.board-card-form button'),
    ].find((node) => node.textContent === 'Create');
    createButton?.click();
    gateAt(h.createGates, 0).resolve(boardOf(alpha, other, seedCard('n', 'ready', 'New')));
    await settle();
    expect(searchInput(h.root).value).toBe('alpha');

    gateAt(h.filterGates, 0).reject(new Error('search fail'));
    await settle();
    expect(filterErrorText(h.root)).toBe('search fail');
    expect(searchInput(h.root).value).toBe('alpha');

    h.renderer.renderError('load boom', NO_RETRY);
    expect(filterSection(h.root)).toBeNull();
    h.renderer.renderBoard(boardOf(alpha, other), h.handlers);
    expect(searchInput(h.root).value).toBe('');
    expect(filterErrorText(h.root)).toBeNull();

    setSearch(h.root, 'pending');
    h.renderer.clear();
    h.renderer.renderBoard(boardOf(alpha, other), h.handlers);
    expect(searchInput(h.root).value).toBe('');
  });

  test('Escape and clear button reset Search, while Escape inside empty Search preserves open panes', async () => {
    const alpha = seedCard('a', 'todo', 'Alpha');
    const beta = seedCard('b', 'todo', 'Beta');
    const h = setupInteractive(boardWithFilters({ search: '   ' }, alpha, beta));

    const wsEvent = keydown(searchInput(h.root), 'Escape');
    expect(wsEvent.defaultPrevented).toBe(true);
    expect(h.filterCalls).toEqual([{ search: '' }]);
    gateAt(h.filterGates, 0).resolve(boardOf(alpha, beta));
    await settle();
    expect(searchInput(h.root).value).toBe('');

    setSearch(h.root, 'alp');
    blurSearch(h.root);
    gateAt(h.filterGates, 1).resolve(boardWithFilters({ search: 'alp' }, alpha, beta));
    await settle();
    expect(cardIds(h.root, 'todo')).toEqual(['a']);

    searchClearButton(h.root).click();
    expect(h.filterCalls.at(-1)).toEqual({ search: '' });
    gateAt(h.filterGates, 2).resolve(boardOf(alpha, beta));
    await settle();
    expect(searchInput(h.root).value).toBe('');
    expect(cardIds(h.root, 'todo')).toEqual(['a', 'b']);

    setSearch(h.root, 'bet');
    blurSearch(h.root);
    gateAt(h.filterGates, 3).resolve(boardWithFilters({ search: 'bet' }, alpha, beta));
    await settle();
    setSearch(h.root, '');
    blurSearch(h.root);
    expect(h.filterCalls.at(-1)).toEqual({ search: '' });
    gateAt(h.filterGates, 4).resolve(boardOf(alpha, beta));
    await settle();
    expect(cardIds(h.root, 'todo')).toEqual(['a', 'b']);

    // Open detail, create form, and move prompt; Escape inside empty Search must keep all three.
    cardNode(h.root, 'a').click();
    panelButton(h.root, 'Move to Done').click();
    h.root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="ready"] .board-column-header button',
      )
      ?.click();
    searchInput(h.root).focus();
    keydown(searchInput(h.root), 'Escape');
    expect(completePrompt(h.root)).not.toBeNull();
    expect(h.root.querySelectorAll('.board-card-form')).toHaveLength(1);
    expect(h.root.querySelectorAll('section.card-detail')).toHaveLength(1);

    keydown(h.root, 'Escape');
    expect(completePrompt(h.root) === null).toBe(true);
    expect(h.root.querySelectorAll('.board-card-form')).toHaveLength(1);
    keydown(h.root, 'Escape');
    expect(h.root.querySelectorAll('.board-card-form')).toHaveLength(0);
    expect(h.root.querySelectorAll('section.card-detail')).toHaveLength(1);
    keydown(h.root, 'Escape');
    expect(h.root.querySelectorAll('section.card-detail')).toHaveLength(0);
  });

  test('assignee select, Clear assignee, Show archived toggle, and real blank project id rejection', async () => {
    const aCard = seedCard('a', 'todo', 'A', undefined, 'p1');
    const bCard = seedCard('b', 'todo', 'B', undefined, 'p2');
    const arc = seedCard('d', 'archived', 'Arc', undefined, 'p1');
    const h = setupInteractive(boardOf(aCard, bCard, arc));

    pickFilterAssignee(h.root, 'p1');
    expect(h.filterCalls).toEqual([{ assigneeProjectId: 'p1' }]);
    expect(filterAssigneeTrigger(h.root).disabled).toBe(true);
    gateAt(h.filterGates, 0).resolve(
      boardWithFilters({ assigneeProjectId: 'p1' }, aCard, bCard, arc),
    );
    await settle();
    expect(filterAssigneeTriggerText(h.root)).toBe('App');
    expect(cardIds(h.root, 'todo')).toEqual(['a']);

    clearAssigneeFilterViaSelect(h.root);
    expect(h.filterCalls.at(-1)).toEqual({ assigneeProjectId: null });
    expect(filterAssigneeTrigger(h.root).disabled).toBe(true);
    gateAt(h.filterGates, 1).resolve(boardOf(aCard, bCard, arc));
    await settle();
    expect(filterAssigneeTriggerText(h.root)).toBe('All projects');
    expect(cardIds(h.root, 'todo')).toEqual(['a', 'b']);

    showArchivedSwitch(h.root).click();
    expect(h.filterCalls.at(-1)).toEqual({ showArchived: true });
    expect(showArchivedSwitch(h.root).disabled).toBe(true);
    gateAt(h.filterGates, 2).resolve(boardWithFilters({ showArchived: true }, aCard, bCard, arc));
    await settle();
    expect(headings(h.root)).toHaveLength(8);
    expect(h.root.querySelectorAll('nav.board-switcher button')).toHaveLength(8);
    expect(cardIds(h.root, 'archived')).toEqual(['d']);

    showArchivedSwitch(h.root).click();
    gateAt(h.filterGates, 3).resolve(boardOf(aCard, bCard, arc));
    await settle();
    expect(headings(h.root)).toHaveLength(7);
    expect(h.root.querySelectorAll('nav.board-switcher button')).toHaveLength(7);

    // Real-command blank project id check: domain rejects without writing host storage.
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(aCard, bCard))]]),
      [{ id: '  ', name: 'Blank', directory: '/b' }],
    );
    const real = await mountBoard(fake, counterDeps());
    pickFilterAssignee(real.root, '  ');
    await settle();
    expect(filterErrorText(real.root)).toBe('Project id is required');
    expect(filterAssigneeTriggerText(real.root)).toBe('All projects');
    expect(fake.setCalls).toBe(0);
  });

  test('no auto-clear on create or move, busy archived form stays silent while hiding, and panes/prompts survive commands', async () => {
    const alpha = seedCard('a', 'todo', 'Alpha', undefined, 'p1');
    const other = seedCard('b', 'todo', 'Beta', undefined, 'p2');
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(boardWithFilters({ assigneeProjectId: 'p1' }, alpha, other)),
        ],
      ]),
      [PROJECT_1, PROJECT_2],
    );
    const mounted = await mountBoard(fake, counterDeps());

    // Create excluded card while assignee filter is active: persisted board keeps filter & card, UI hides card.
    mounted.root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="todo"] .board-column-header button',
      )
      ?.click();
    const createInput = mounted.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (createInput) {
      createInput.value = 'Excluded';
      createInput.dispatchEvent(new window.Event('input'));
    }
    const createBtn = [
      ...mounted.root.querySelectorAll<HTMLButtonElement>('.board-card-form button'),
    ].find((node) => node.textContent === 'Create');
    createBtn?.click();
    await settle();
    expect(mounted.root.querySelectorAll('.board-card-form')).toHaveLength(0);
    expect(cardIds(mounted.root, 'ready')).toEqual(['a']);
    const savedAfterCreate = deserializeBoardState(fake.store.get(BOARD_STORAGE_KEY));
    expect(savedAfterCreate.filters).toEqual({ assigneeProjectId: 'p1' });
    expect(savedAfterCreate.tasks.map((task: TaskCard) => task.title)).toContain('Excluded');

    // Interactive move to Archived keeps detail open and filter active.
    cardNode(mounted.root, 'a').click();
    panelButton(mounted.root, 'Move to Archived').click();
    const moveConfirmBtn = [
      ...(movePrompt(mounted.root)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
    ].find((node) => node.textContent === 'Move');
    moveConfirmBtn?.click();
    await settle();
    expect(mounted.root.querySelectorAll('section.card-detail')).toHaveLength(1);
    expect(deserializeBoardState(fake.store.get(BOARD_STORAGE_KEY)).filters).toEqual({
      assigneeProjectId: 'p1',
    });

    // Busy create form on archived + Show archived toggle off drops cleanly on reject without showing error.
    const h = setupInteractive(boardWithFilters({ showArchived: true }, alpha));
    h.root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="archived"] .board-column-header button',
      )
      ?.click();
    const arcInput = h.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (arcInput) {
      arcInput.value = 'Arc draft';
      arcInput.dispatchEvent(new window.Event('input'));
    }
    const arcCreateBtn = [
      ...h.root.querySelectorAll<HTMLButtonElement>('.board-card-form button'),
    ].find((node) => node.textContent === 'Create');
    arcCreateBtn?.click();
    // Plus on another column ignored while busy.
    h.root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="todo"] .board-column-header button',
      )
      ?.click();
    expect(h.root.querySelectorAll('section[data-column-id="todo"] .board-card-form')).toHaveLength(
      0,
    );

    showArchivedSwitch(h.root).click();
    gateAt(h.filterGates, 0).resolve(boardOf(alpha));
    await settle();
    expect(h.root.querySelectorAll('.board-card-form')).toHaveLength(0);
    gateAt(h.createGates, 0).reject(new Error('late create failure'));
    await settle();
    expect(h.root.querySelectorAll('.board-card-form')).toHaveLength(0);
    expect(filterErrorText(h.root)).toBeNull();

    // Preserving move prompt, edit draft, and open create form across interactive toggle & migrating archived prompt.
    const h2 = setupInteractive(boardOf(alpha));
    h2.root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="ready"] .board-column-header button',
      )
      ?.click();
    cardNode(h2.root, 'a').click();
    panelButton(h2.root, 'Move to Archived').click();
    panelButton(h2.root, 'Edit').click();
    setField(panelField(h2.root, 'Title'), 'Draft title');

    showArchivedSwitch(h2.root).click();
    gateAt(h2.filterGates, 0).resolve(boardWithFilters({ showArchived: true }, alpha));
    await settle();
    expect(h2.root.querySelectorAll('.board-card-form')).toHaveLength(1);
    expect(panelField(h2.root, 'Title').value).toBe('Draft title');
    expect(h2.root.querySelectorAll('section.card-move')).toHaveLength(1);
    expect(movePrompt(h2.root)?.parentElement === columnNode(h2.root, 'archived')).toBe(true);

    showArchivedSwitch(h2.root).click();
    gateAt(h2.filterGates, 1).reject(new Error('toggle failed'));
    await settle();
    expect(filterErrorText(h2.root)).toBe('toggle failed');
    expect(panelField(h2.root, 'Title').value).toBe('Draft title');

    showArchivedSwitch(h2.root).click();
    gateAt(h2.filterGates, 2).resolve(boardOf(alpha));
    await settle();
    expect(movePrompt(h2.root)?.parentElement === h2.root).toBe(true);
    expect(h2.root.querySelectorAll('section.card-move')).toHaveLength(1);
  });

  test('isolates per-owner errors and enforces generation guard across clear and renderError', async () => {
    const h = setupInteractive(boardOf(seedCard('a', 'todo', 'Alpha')));

    setSearch(h.root, 'q');
    blurSearch(h.root);
    pickFilterAssignee(h.root, 'p1');
    showArchivedSwitch(h.root).click();

    gateAt(h.filterGates, 0).reject(new Error('search err'));
    gateAt(h.filterGates, 1).reject(new Error('assignee err'));
    gateAt(h.filterGates, 2).reject(new Error('toggle err'));
    await settle();
    expect(filterErrorText(h.root)).toBe('search err\nassignee err\ntoggle err');

    pickFilterAssignee(h.root, 'p1');
    gateAt(h.filterGates, 3).resolve(
      boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo', 'Alpha')),
    );
    await settle();
    expect(filterErrorText(h.root)).toBe('search err\ntoggle err');

    // Generation guard: stale rejection ignored; stale resolve paints over error screen cleanly.
    const h2 = setupInteractive(boardOf(seedCard('a', 'todo', 'Alpha')));
    setSearch(h2.root, 'one');
    blurSearch(h2.root);
    pickFilterAssignee(h2.root, 'p1');
    h2.renderer.renderError('load boom', NO_RETRY);

    gateAt(h2.filterGates, 0).reject(new Error('stale err'));
    await settle();
    expect(filterSection(h2.root) === null).toBe(true);
    expect(h2.root.querySelector('.board-error .oc-sdk-text')?.textContent).toBe('load boom');

    gateAt(h2.filterGates, 1).resolve(
      boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo', 'Alpha')),
    );
    await settle();
    expect(filterSection(h2.root)).not.toBeNull();
    expect(h2.root.querySelector('.board-error') === null).toBe(true);
    expect(searchInput(h2.root).value).toBe('');
  });
});

function normalizeSelectIds(html: string): string {
  return html.replace(/oc-sdk-select-\d+/g, 'oc-sdk-select-N');
}

function filterSectionHtml(root: HTMLElement): string {
  const section = filterSection(root)?.cloneNode(true);
  if (!(section instanceof HTMLElement)) {
    return '';
  }
  for (const slot of section.querySelectorAll('.board-filters-clear-slot')) {
    if (!slot.classList.contains('board-filters-clear-slot--visible')) {
      slot.remove();
    }
  }
  section.querySelector('.board-filters-messages:empty')?.remove();
  return normalizeSelectIds(section.outerHTML);
}

function watchRemovals(target: EventTarget | null, types: readonly string[]) {
  if (target === null) {
    throw new Error('missing event target for listener spy');
  }
  const counts = new Map<string, number>(types.map((type) => [type, 0]));
  const original = target.removeEventListener.bind(target);
  target.removeEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ) => {
    if (counts.has(type)) {
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    return original(type, listener, options);
  }) as typeof target.removeEventListener;
  return () => ({
    counts: Object.fromEntries(counts),
    connected: target instanceof Node ? target.isConnected : false,
  });
}

describe('board filters setProjects sync, disposal, parity, focus/scroll, and multi-surface', () => {
  test('setProjects updates filter bar in place before detail check, skips equal states, and leaves pre-paint/error untouched', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');

    renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
    expect(filterSection(root) === null).toBe(true);

    renderer.setProjects({ status: 'loading', projects: [] });
    renderer.renderBoard(
      boardWithFilters(
        { assigneeProjectId: 'p1' },
        seedCard('a', 'todo', 'Alpha', undefined, 'p1'),
      ),
      UNUSED_HANDLERS,
    );
    expect(filterAssigneeTriggerText(root)).toBe('Loading projects...');
    expect(filterCurrentText(root)).toBe('Filtered project: p1');

    // No card detail open (`detail === null`) — setProjects still updates card meta and filter bar in place.
    renderer.setProjects({ status: 'ready', projects: [PROJECT_1, PROJECT_2] });
    expect(filterAssigneeTriggerText(root)).toBe('App');
    expect(filterCurrentText(root) === null).toBe(true);
    expect(root.querySelector('.board-card-assignee')?.textContent).toBe('App');

    const section = filterSection(root);
    if (section === null) {
      throw new Error('missing filter section');
    }
    const observer = new window.MutationObserver(() => undefined);
    observer.observe(section, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    try {
      renderer.setProjects({
        status: 'ready',
        projects: [
          { id: 'p1', name: 'App', directory: '/app' },
          { id: 'p2', name: 'Docs', directory: '/docs' },
        ],
      });
      expect(observer.takeRecords()).toHaveLength(0);

      renderer.setProjects({
        status: 'error',
        projects: [PROJECT_1, PROJECT_2],
        message: 'Host err',
      });
      expect(observer.takeRecords().length).toBeGreaterThan(0);
      expect(filterHostErrorText(root)).toBe('Host err');
    } finally {
      observer.disconnect();
    }

    renderer.renderError('load err', NO_RETRY);
    renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
    expect(filterSection(root) === null).toBe(true);
    expect(root.querySelector('.board-error .oc-sdk-text')?.textContent).toBe('load err');
  });

  test('open assignee popup updates options in place, closes on disable keeping Clear assignee order, and matches full paint outerHTML', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
    renderer.renderBoard(
      boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo')),
      UNUSED_HANDLERS,
    );

    openFilterAssignee(root);
    expect(root.querySelector('section.board-filters .oc-sdk-popup')).not.toBeNull();

    renderer.setProjects({ status: 'ready', projects: [PROJECT_1, PROJECT_2] });
    expect(root.querySelector('section.board-filters .oc-sdk-popup')).not.toBeNull();
    expect(filterAssigneeOptionLabels(root)).toEqual(['All projects', 'App', 'Docs']);

    renderer.setProjects({ status: 'ready', projects: [] });
    expect(root.querySelector('section.board-filters .oc-sdk-popup') === null).toBe(true);
    expect(filterAssigneeTrigger(root).disabled).toBe(true);
    expect(filterAssigneeTriggerText(root)).toBe('No projects available');
    expect(
      [
        ...(root.querySelector('section.board-filters .board-filters-assignee')?.children ?? []),
      ].map((node) => node.className),
    ).toEqual(['oc-sdk oc-sdk-select']);

    // Normalized outerHTML parity between in-place syncBoardFilters and fresh paint().
    const transitions = [
      {
        projects: { status: 'loading' as const, projects: [PROJECT_1] },
        board: boardWithFilters({ assigneeProjectId: 'missing' }),
      },
      {
        projects: { status: 'error' as const, projects: [PROJECT_1], message: 'Net fail' },
        board: boardWithFilters({ assigneeProjectId: 'missing' }),
      },
      {
        projects: { status: 'ready' as const, projects: [PROJECT_1, PROJECT_2] },
        board: boardWithFilters({ assigneeProjectId: 'p1', showArchived: true }),
      },
    ];

    const syncRoot = rootWithId();
    const syncRenderer = new SurfaceRenderer(syncRoot, 'page');
    syncRenderer.setProjects({ status: 'loading', projects: [] });
    syncRenderer.renderBoard(boardOf(), UNUSED_HANDLERS);

    for (const step of transitions) {
      syncRenderer.renderBoard(step.board, UNUSED_HANDLERS);
      syncRenderer.setProjects(step.projects);

      const freshRoot = rootWithId();
      const freshRenderer = new SurfaceRenderer(freshRoot, 'page');
      freshRenderer.setProjects(step.projects);
      freshRenderer.renderBoard(step.board, UNUSED_HANDLERS);

      expect(normalizeSelectIds(filterSection(syncRoot)?.outerHTML ?? '')).toBe(
        normalizeSelectIds(filterSection(freshRoot)?.outerHTML ?? ''),
      );
      expect(syncRoot.querySelectorAll('.board-filters-status').length).toBeLessThanOrEqual(1);
      expect(syncRoot.querySelectorAll('.board-filters-host-error').length).toBeLessThanOrEqual(1);
      expect(
        syncRoot.querySelectorAll('.board-filters-assignee-current').length,
      ).toBeLessThanOrEqual(1);
    }
  });

  test('disposes filter handles and listeners once per teardown/remount and balances window resize/scroll listeners', () => {
    const addSpy = spyOn(window, 'addEventListener');
    const removeSpy = spyOn(window, 'removeEventListener');
    try {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
      renderer.renderBoard(
        boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo')),
        UNUSED_HANDLERS,
      );

      // 1) renderBoard preserves filterView and does not dispose selectHandle.
      const checkKeep = watchRemovals(
        filterSection(root)?.querySelector('.oc-sdk-select') ?? null,
        ['focusout'],
      );
      renderer.renderBoard(
        boardWithFilters({ assigneeProjectId: 'p1', search: 'x' }, seedCard('a', 'todo')),
        UNUSED_HANDLERS,
      );
      expect(checkKeep()).toEqual({ counts: { focusout: 0 }, connected: true });

      // 2) popup-disable remount disposes selectHandle once.
      const checkRemount = watchRemovals(
        filterSection(root)?.querySelector('.oc-sdk-select') ?? null,
        ['focusout'],
      );
      openFilterAssignee(root);
      renderer.setProjects({ status: 'ready', projects: [] });
      expect(checkRemount()).toEqual({ counts: { focusout: 1 }, connected: false });

      // 3) clear() disposes every filter control listener once and detaches them.
      renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
      renderer.renderBoard(
        boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo')),
        UNUSED_HANDLERS,
      );
      const checkSelectClear = watchRemovals(
        filterSection(root)?.querySelector('.oc-sdk-select') ?? null,
        ['focusout'],
      );
      const checkSearchInput = watchRemovals(searchInput(root), ['input', 'keydown']);
      const checkSearchClear = watchRemovals(searchClearButton(root), ['click']);
      const checkSwitch = watchRemovals(showArchivedSwitch(root), ['click']);
      openFilterAssignee(root);
      renderer.clear();
      expect(checkSelectClear()).toEqual({ counts: { focusout: 1 }, connected: false });
      expect(checkSearchInput()).toEqual({ counts: { input: 1, keydown: 1 }, connected: false });
      expect(checkSearchClear()).toEqual({ counts: { click: 1 }, connected: false });
      expect(checkSwitch()).toEqual({ counts: { click: 1 }, connected: false });

      // 4) renderError() disposes selectHandle once.
      renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
      const checkError = watchRemovals(
        filterSection(root)?.querySelector('.oc-sdk-select') ?? null,
        ['focusout'],
      );
      openFilterAssignee(root);
      renderer.renderError('err', NO_RETRY);
      expect(checkError()).toEqual({ counts: { focusout: 1 }, connected: false });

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
    }
  });

  test('verifies exact focus and scrollIntoView calls across mount, typing, clear, Escape, select, toggle, and popup-disable', async () => {
    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      const root = rootWithId();
      const anchor = document.createElement('button');
      anchor.textContent = 'anchor';
      document.body.append(anchor);
      anchor.focus();

      const gates: Array<Deferred<BoardState>> = [];
      let focusAtSelect = -1;
      let scrollAtSelect = -1;
      const handlers: BoardHandlers = {
        ...UNUSED_HANDLERS,
        onSetBoardFilters: (input) => {
          if (input.assigneeProjectId !== undefined && input.assigneeProjectId !== null) {
            focusAtSelect = focusSpy.mock.calls.length;
            scrollAtSelect = scrollSpy.mock.calls.length;
          }
          const gate = deferred<BoardState>();
          gates.push(gate);
          return gate.promise;
        },
      };

      const renderer = new SurfaceRenderer(root, 'page');
      focusSpy.mockClear();
      scrollSpy.mockClear();

      renderer.setProjects({ status: 'ready', projects: [PROJECT_1] });
      renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), handlers);
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);

      setSearch(root, 'alp');
      blurSearch(root);
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      gateAt(gates, 0).resolve(boardWithFilters({ search: 'alp' }, seedCard('a', 'todo', 'Alpha')));
      await settle();
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);

      // Escape clear: clear spies after input.focus(), snapshot right after keydown returns.
      searchInput(root).focus();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      keydown(searchInput(root), 'Escape');
      const focusAfterEscape = focusSpy.mock.calls.length;
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      gateAt(gates, 1).resolve(boardOf(seedCard('a', 'todo', 'Alpha')));
      await settle();
      expect(focusSpy.mock.calls.length).toBe(focusAfterEscape);
      expect(scrollSpy).toHaveBeenCalledTimes(0);

      // Search clear button: clear spies after input.focus(), snapshot right after click returns.
      setSearch(root, 'a');
      blurSearch(root);
      gateAt(gates, 2).resolve(boardWithFilters({ search: 'a' }, seedCard('a', 'todo', 'Alpha')));
      await settle();
      searchInput(root).focus();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      searchClearButton(root).click();
      const focusAfterClearBtn = focusSpy.mock.calls.length;
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      gateAt(gates, 3).resolve(boardOf(seedCard('a', 'todo', 'Alpha')));
      await settle();
      expect(focusSpy.mock.calls.length).toBe(focusAfterClearBtn);
      expect(scrollSpy).toHaveBeenCalledTimes(0);

      // pickFilterAssignee: snapshot inside onSetBoardFilters must not grow on busy paint or resolve.
      focusSpy.mockClear();
      scrollSpy.mockClear();
      pickFilterAssignee(root, 'p1');
      expect(focusAtSelect).toBeGreaterThanOrEqual(0);
      expect(focusSpy.mock.calls.length).toBe(focusAtSelect);
      expect(scrollSpy.mock.calls.length).toBe(scrollAtSelect);
      gateAt(gates, 4).resolve(
        boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo', 'Alpha')),
      );
      await settle();
      expect(focusSpy.mock.calls.length).toBe(focusAtSelect);
      expect(scrollSpy.mock.calls.length).toBe(scrollAtSelect);

      // Clear assignee + Show archived + setProjects (popup closed): 0 focus/scroll.
      anchor.focus();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      clearAssigneeFilterViaSelect(root);
      gateAt(gates, 5).resolve(boardOf(seedCard('a', 'todo', 'Alpha')));
      await settle();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      showArchivedSwitch(root).click();
      gateAt(gates, 6).resolve(
        boardWithFilters({ showArchived: true }, seedCard('a', 'todo', 'Alpha')),
      );
      await settle();
      renderer.setProjects({ status: 'ready', projects: [PROJECT_1, PROJECT_2] });
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);

      // Popup-disable remount: clear spies AFTER openFilterAssignee and BEFORE setProjects(ready []).
      openFilterAssignee(root);
      focusSpy.mockClear();
      scrollSpy.mockClear();
      renderer.setProjects({ status: 'ready', projects: [] });
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
    } finally {
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }
  });

  test('both panel and page mount identical filter bars, keep Search across reload, and share saved filters', async () => {
    const initial = boardOf(
      seedCard('a', 'todo', 'Alpha', undefined, 'p1'),
      seedCard('b', 'archived', 'Alpha old', undefined, 'p1'),
    );
    const fake = fakeHost(
      new Map<string, JsonValue>([[BOARD_STORAGE_KEY, serializeBoardState(initial)]]),
      [PROJECT_1, PROJECT_2],
    );

    const panelRoot = rootWithId();
    const panelReady = createBoardReady(new SurfaceRenderer(panelRoot, 'panel'), {
      surface: 'panel',
    });
    const pageRoot = rootWithId();
    const pageReady = createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' });

    await panelReady(fake.host);
    await pageReady(fake.host);

    expect(filterSection(panelRoot)?.querySelector('button.board-settings-open')).toBeNull();
    expect(filterSection(pageRoot)?.querySelector('button.board-settings-open')).toBeNull();
    expect(filterSectionHtml(panelRoot)).toBe(filterSectionHtml(pageRoot));

    // Second ready call on panel preserves exact search input reference and single filter section.
    const originalSearch = searchInput(panelRoot);
    await panelReady(fake.host);
    expect(searchInput(panelRoot) === originalSearch).toBe(true);
    expect(panelRoot.querySelectorAll('section.board-filters')).toHaveLength(1);

    setSearch(panelRoot, 'alpha');
    blurSearch(panelRoot);
    await settle();
    showArchivedSwitch(panelRoot).click();
    await settle();

    // Reloading page sees persisted search + showArchived from panel.
    await pageReady(fake.host);
    expect(searchInput(pageRoot).value).toBe('alpha');
    expect(showArchivedSwitch(pageRoot).getAttribute('aria-checked')).toBe('true');
    expect(headings(pageRoot)).toHaveLength(8);
    expect(cardIds(pageRoot, 'archived')).toEqual(['b']);
  });
});
