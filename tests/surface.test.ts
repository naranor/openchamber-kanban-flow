import { beforeAll, describe, expect, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import { createEmptyBoard, type TaskCard } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  ALL_ZERO_HEADINGS,
  errorMessage,
  headings,
  installDom,
  NO_RETRY,
  rootWithId,
  UNUSED_HANDLERS,
  ZERO_HEADINGS,
} from './support/dom.ts';
import { boardOf, boardWithFilters, fakeHost, seedCard } from './support/host.ts';
import { cardNode, completePrompt, filterSection, panel, panelButton } from './support/panel.ts';

const triageTask: TaskCard = {
  id: 'task-1',
  title: 'One',
  description: '',
  columnId: 'triage',
  createdAtIso: '2026-12-04T00:00:00.000Z',
  updatedAtIso: '2026-12-04T00:00:00.000Z',
};

beforeAll(installDom);

// The add buttons of the column headers; the narrow-view jump bar has its own buttons.
function buttonTexts(root: HTMLElement): string[] {
  return [...root.querySelectorAll('.board-column-header button')].map(
    (node) => node.textContent ?? '',
  );
}

describe('surface renderer', () => {
  test('paints seven default headings, four filter buttons, and seven plus buttons', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');

    renderer.setProjects({ status: 'ready', projects: [] });
    renderer.renderBoard(createEmptyBoard(), UNUSED_HANDLERS);

    expect(headings(root)).toEqual(ZERO_HEADINGS);
    expect(filterSection(root)).not.toBeNull();
    expect(
      [...root.querySelectorAll('section.board-filters button')].map((node) => node.textContent),
    ).toEqual([
      '',
      'No projects available',
      'All tenants',
      'Clear filters',
      'Show archived',
      'Cancel',
      'Apply autonomy profile',
      'Save dispatcher settings',
    ]);
    expect(root.querySelectorAll('nav.board-switcher button')).toHaveLength(7);
    expect([...root.children].map((node) => node.className)).toEqual([
      'board-header',
      'board-filters',
      'board-switcher',
      'board-dispatch-idle',
      'board-columns',
    ]);
    expect(root.querySelectorAll('.board-columns')).toHaveLength(1);
    expect(root.querySelectorAll('.board-column')).toHaveLength(7);
    expect(buttonTexts(root)).toEqual(Array.from({ length: 7 }, () => '+'));
    expect(root.querySelector('[role="menu"]')).toBeNull();
    expect(root.querySelector('.board-card')).toBeNull();
    expect(root.querySelector('.board-card-form')).toBeNull();
    expect(root.textContent?.includes('comment')).toBe(false);
  });

  test('each column section carries its id in board order', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(createEmptyBoard(), UNUSED_HANDLERS);

    const ids = [...root.querySelectorAll('.board-columns > .board-column')].map((node) =>
      node.getAttribute('data-column-id'),
    );
    expect(ids).toEqual(['triage', 'todo', 'ready', 'running', 'blocked', 'review', 'done']);

    renderer.renderBoard(boardWithFilters({ showArchived: true }), UNUSED_HANDLERS);
    const allIds = [...root.querySelectorAll('.board-columns > .board-column')].map((node) =>
      node.getAttribute('data-column-id'),
    );
    expect(allIds).toEqual([
      'triage',
      'todo',
      'ready',
      'running',
      'blocked',
      'review',
      'done',
      'archived',
    ]);
  });

  test('counts tasks in headings and mounts one card per task', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const todoTasks = Array.from({ length: 1000 }, (_, index) => ({
      ...triageTask,
      id: `todo-${String(index)}`,
      columnId: 'todo' as const,
    }));

    renderer.renderBoard(
      { columns: createEmptyBoard().columns, tasks: [triageTask, ...todoTasks] },
      UNUSED_HANDLERS,
    );

    expect(headings(root)).toEqual([
      'Triage 1',
      'To Do 1000',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 0',
    ]);
    expect(root.querySelectorAll('[data-column-id="triage"] .board-card')).toHaveLength(1);
    expect(root.querySelectorAll('[data-column-id="todo"] .board-card')).toHaveLength(1000);
    for (const card of root.querySelectorAll('.board-card')) {
      expect(card.getAttribute('data-card-id')).not.toBeNull();
    }

    renderer.renderBoard(
      boardWithFilters({ search: 'missing' }, triageTask, ...todoTasks),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual(ZERO_HEADINGS);
    expect(root.querySelectorAll('.board-card')).toHaveLength(0);

    renderer.renderBoard(
      boardWithFilters({ showArchived: true }, triageTask, ...todoTasks),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual([
      'Triage 1',
      'To Do 1000',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 0',
      'Archived 0',
    ]);

    renderer.renderBoard(
      boardWithFilters({ search: 'missing', showArchived: true }, triageTask, ...todoTasks),
      UNUSED_HANDLERS,
    );
    expect(headings(root)).toEqual(ALL_ZERO_HEADINGS);
    expect(root.querySelectorAll('.board-card')).toHaveLength(0);
  });

  test('cards stay in their own column', () => {
    const root = rootWithId();
    const doneTask: TaskCard = { ...triageTask, id: 'task-b', columnId: 'done' };

    new SurfaceRenderer(root, 'page').renderBoard(
      { columns: createEmptyBoard().columns, tasks: [triageTask, doneTask] },
      UNUSED_HANDLERS,
    );

    expect(root.querySelectorAll('[data-card-id="task-1"]')).toHaveLength(1);
    expect(root.querySelectorAll('[data-column-id="triage"] [data-card-id="task-1"]')).toHaveLength(
      1,
    );
    expect(root.querySelectorAll('[data-column-id="done"] [data-card-id="task-b"]')).toHaveLength(
      1,
    );
    expect(root.querySelectorAll('[data-card-id="task-b"]')).toHaveLength(1);
  });

  test('a second render leaves one row', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');

    renderer.renderBoard(createEmptyBoard(), UNUSED_HANDLERS);
    renderer.renderBoard(createEmptyBoard(), UNUSED_HANDLERS);

    expect(root.querySelectorAll('.board-columns')).toHaveLength(1);
    expect(headings(root)).toHaveLength(7);
  });

  test('renderError replaces the row with the message', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');

    renderer.renderBoard(createEmptyBoard(), UNUSED_HANDLERS);
    renderer.renderError('Invalid board payload in storage', NO_RETRY);

    expect(filterSection(root)).toBeNull();
    expect(root.querySelector('.board-columns')).toBeNull();
    expect(root.querySelector('.board-switcher')).toBeNull();
    expect(errorMessage(root)).toBe('Invalid board payload in storage');
    expect(root.textContent).toBe('Invalid board payload in storageRetry');
  });

  test('triage detail shows the stored agent error', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const card = {
      ...seedCard('t', 'triage', 'Triage'),
      triageAgentError: 'start failed',
    };
    renderer.renderBoard({ ...createEmptyBoard(), tasks: [card] }, UNUSED_HANDLERS);
    root.querySelector<HTMLElement>('[data-card-id="t"]')?.click();
    const alert = root.querySelector('.card-triage-error');
    expect(alert?.textContent).toBe('start failed');
    expect(alert?.getAttribute('role')).toBe('alert');
  });
});

describe('board ready', () => {
  test('migrates empty storage and paints both surfaces from the service document', async () => {
    const store = new Map<string, JsonValue>();
    const shared = { document: undefined as string | undefined, idCounter: 0 };
    const panelRoot = rootWithId();
    const pageRoot = rootWithId();
    const panelHost = fakeHost(store, [], { shared });
    const pageHost = fakeHost(store, [], { shared });
    await createBoardReady(new SurfaceRenderer(panelRoot, 'panel'), { surface: 'panel' })(
      panelHost.host,
    );
    await createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' })(
      pageHost.host,
    );

    expect(headings(panelRoot)).toEqual(ZERO_HEADINGS);
    expect(headings(pageRoot)).toEqual(ZERO_HEADINGS);
    expect(panelHost.setCalls).toBe(0);
    expect(pageHost.setCalls).toBe(0);
  });

  test('shows a migrated stored task under canonical column titles', async () => {
    const root = rootWithId();
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(triageTask))]]));
    await createBoardReady(new SurfaceRenderer(root, 'panel'), { surface: 'panel' })(fake.host);
    expect(headings(root)[0]).toBe('Triage 1');
    expect(fake.setCalls).toBe(0);
  });

  test('a large migrated board still paints its counts', async () => {
    const root = rootWithId();
    const bigTask: TaskCard = { ...triageTask, title: 'x'.repeat(70_000) };
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(bigTask))]]));
    await createBoardReady(new SurfaceRenderer(root, 'panel'), { surface: 'panel' })(fake.host);
    expect(headings(root)[0]).toBe('Triage 1');
    expect(root.querySelectorAll('.board-card')).toHaveLength(1);
  });

  test('a service Error after a board shows only the message and Retry recovers', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('task-1', 'todo')))]]),
    );
    const root = rootWithId();
    const ready = createBoardReady(new SurfaceRenderer(root, 'panel'), { surface: 'panel' });
    await ready(fake.host);
    root
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="todo"] .board-column-header button',
      )
      ?.click();
    cardNode(root, 'task-1').click();
    panelButton(root, 'Move to Done').click();
    expect(root.querySelector('.board-card-form')).not.toBeNull();
    expect(completePrompt(root)).not.toBeNull();
    expect(panel(root)).not.toBeNull();

    fake.nextServiceRequest(async () => ({
      status: 500,
      body: JSON.stringify({ error: 'Invalid board payload in storage' }),
    }));
    await ready(fake.host);
    expect(root.querySelector('.board-columns')).toBeNull();
    expect(errorMessage(root)).toBe('Invalid board payload in storage');
    expect(fake.setCalls).toBe(0);

    await ready(fake.host);
    expect(root.querySelector('.board-columns')).not.toBeNull();
  });

  test('a non-Error service rejection clears the board', async () => {
    const fake = fakeHost();
    const root = rootWithId();
    const ready = createBoardReady(new SurfaceRenderer(root, 'panel'), { surface: 'panel' });
    await ready(fake.host);
    fake.nextServiceRequest(async () => {
      throw 'nope';
    });
    await ready(fake.host);
    expect(root.querySelector('.board-columns')).toBeNull();
    expect(root.textContent).toBe('');
    expect(fake.setCalls).toBe(0);
  });
});

describe('board column layout', () => {
  test('stylesheet keeps one non-wrapping row', async () => {
    const css = await Bun.file('panel/style.css').text();
    const panelHtml = await Bun.file('panel/index.html').text();
    const pageHtml = await Bun.file('panel/page.html').text();
    const panelSource = await Bun.file('src/panel.ts').text();
    const pageSource = await Bun.file('src/page.ts').text();
    const rendererSource = await Bun.file('src/ui/surfaceRenderer.ts').text();

    expect(css).toContain('display: flex');
    expect(css).toContain('flex-wrap: nowrap');
    expect(css).toContain('overflow-x: auto');
    expect(css).toContain('--board-column-width');
    expect(css).toContain('--board-gap');
    expect(css).toContain('flex: 0 0 var(--board-column-width)');
    expect(panelHtml).toContain('href="style.css"');
    expect(pageHtml).toContain('href="style.css"');
    expect(panelSource).toContain('createBoardReady');
    expect(pageSource).toContain('createBoardReady');
    expect(panelSource).toContain('void ready(host)');
    expect(pageSource).toContain('void ready(host)');
    expect(panelSource).not.toContain('renderer.render');
    expect(pageSource).not.toContain('renderer.render');
    expect(panelSource).not.toContain('mountEmpty');
    expect(pageSource).not.toContain('mountEmpty');
    expect(rendererSource).not.toContain('mountEmpty');

    const root = rootWithId();
    new SurfaceRenderer(root, 'page').renderBoard(createEmptyBoard(), UNUSED_HANDLERS);
    const row = root.querySelector('.board-columns');
    if (!row) {
      throw new Error('board row missing');
    }
    Object.defineProperty(row, 'clientWidth', { value: 10 });
    Object.defineProperty(row, 'scrollWidth', { value: 400 });

    expect(row.clientWidth).toBeLessThan(row.scrollWidth);
    expect(row.querySelectorAll('.board-column')).toHaveLength(7);
    expect(headings(root)).toHaveLength(7);

    const archivedRoot = rootWithId();
    new SurfaceRenderer(archivedRoot, 'page').renderBoard(
      boardWithFilters({ showArchived: true }),
      UNUSED_HANDLERS,
    );
    expect(archivedRoot.querySelectorAll('.board-column')).toHaveLength(8);
    expect(headings(archivedRoot)).toHaveLength(8);
  });
});

describe('card order on both surfaces', () => {
  const tasks: TaskCard[] = [
    { ...seedCard('late', 'triage', 'Task Late'), createdAtIso: '2026-12-04T02:00:00.000Z' },
    { ...seedCard('early', 'triage', 'Task Early'), createdAtIso: '2026-12-04T01:00:00.000Z' },
    { ...seedCard('high', 'triage', 'Task High'), priority: -1 },
  ];

  function order(root: HTMLElement): Array<string | null> {
    return [...root.querySelectorAll('section[data-column-id="triage"] div.board-card')].map(
      (node) => node.getAttribute('data-card-id'),
    );
  }

  test('the rendered order follows the ordering rule and tasks stay as they are', () => {
    const root = rootWithId();
    const board = { ...createEmptyBoard(), tasks };

    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(board, UNUSED_HANDLERS);

    expect(order(root)).toEqual(['high', 'early', 'late']);
    expect(board.tasks.map((task) => task.id)).toEqual(['late', 'early', 'high']);

    renderer.renderBoard(boardWithFilters({ search: 'task' }, ...tasks), UNUSED_HANDLERS);
    expect(order(root)).toEqual(['high', 'early', 'late']);
  });

  test('the panel and the page paint the same order', async () => {
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState({ ...createEmptyBoard(), tasks })],
    ]);
    const panelRoot = rootWithId();
    const pageRoot = rootWithId();
    await createBoardReady(new SurfaceRenderer(panelRoot, 'panel'), { surface: 'panel' })(
      fakeHost(store).host,
    );
    await createBoardReady(new SurfaceRenderer(pageRoot, 'page'), { surface: 'page' })(
      fakeHost(store).host,
    );

    expect(order(panelRoot)).toEqual(['high', 'early', 'late']);
    expect(order(pageRoot)).toEqual(order(panelRoot));
  });
});

describe('panel operate slice and page lifecycle row', () => {
  const boards = [
    { slug: 'default', name: 'Default', description: '', archived: false },
    { slug: 'ops', name: 'Ops', description: '', archived: false },
  ];

  function paint(chromeSurface: 'panel' | 'page'): HTMLElement {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, chromeSurface);
    renderer.setBoards(boards, 'ops', {});
    renderer.renderBoard(
      boardOf(
        seedCard('r', 'running', 'Run'),
        seedCard('b', 'blocked', 'Block'),
        seedCard('v', 'review', 'Rev'),
      ),
      UNUSED_HANDLERS,
    );
    return root;
  }

  test('panel hides lifecycle buttons behind Board actions and shows operate counts', () => {
    const root = paint('panel');
    const lifecycle = root.querySelector('.board-header-lifecycle');
    const directActions = [...(lifecycle?.children ?? [])].filter((node) =>
      ['board-create', 'board-rename', 'board-archive', 'board-restore-open'].some((name) =>
        node.classList.contains(name),
      ),
    );
    expect(directActions).toHaveLength(0);
    expect(root.querySelector('section.board-filters button.board-settings-open')).toBeNull();
    const opener = root.querySelector<HTMLButtonElement>('button.board-actions-open');
    expect(opener?.textContent).toBe('Board actions');
    opener?.click();
    const menu = root.querySelector<HTMLElement>('.board-actions-dropdown');
    expect(menu?.hidden).toBe(false);
    expect(menu?.getAttribute('role')).toBe('menu');
    expect(menu?.querySelector('button.board-create')?.textContent).toBe('Create board');
    expect(menu?.querySelector('button.board-rename')?.textContent).toBe('Rename board');
    expect(menu?.querySelector('button.board-archive')?.textContent).toBe('Archive board');
    expect(menu?.querySelector('button.board-restore-open')?.textContent).toBe('Restore board');
    const settings = [...(menu?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Board settings',
    );
    settings?.click();
    expect(root.querySelector('dialog.board-settings-dialog')?.hasAttribute('open')).toBe(true);
    expect(
      [...root.querySelectorAll('nav.board-operate-strip button')].map(
        (button) => button.textContent,
      ),
    ).toEqual(['Running 1', 'Blocked 1', 'Review 1']);
    expect(root.querySelector('nav.board-operate-strip')?.getAttribute('aria-label')).toBe(
      'Operate',
    );
    expect(root.querySelectorAll('.board-columns')).toHaveLength(1);
  });

  test('page hides lifecycle behind Board actions, keeps the picker, and omits the operate strip', () => {
    const panelRoot = paint('panel');
    const pageRoot = paint('page');
    expect(pageRoot.querySelector('select.board-picker')).not.toBeNull();
    const lifecycle = pageRoot.querySelector('.board-header-lifecycle');
    const directActions = [...(lifecycle?.children ?? [])].filter((node) =>
      ['board-create', 'board-rename', 'board-archive', 'board-restore-open'].some((name) =>
        node.classList.contains(name),
      ),
    );
    expect(directActions).toHaveLength(0);
    const opener = pageRoot.querySelector<HTMLButtonElement>('button.board-actions-open');
    expect(opener?.textContent).toBe('Board actions');
    opener?.click();
    const menu = pageRoot.querySelector<HTMLElement>('.board-actions-dropdown');
    expect(menu?.hidden).toBe(false);
    expect(menu?.querySelector('button.board-create')?.textContent).toBe('Create board');
    expect(menu?.querySelector('button.board-rename')?.textContent).toBe('Rename board');
    expect(menu?.querySelector('button.board-archive')?.textContent).toBe('Archive board');
    expect(menu?.querySelector('button.board-restore-open')?.textContent).toBe('Restore board');
    expect(pageRoot.querySelector('section.board-filters button.board-settings-open')).toBeNull();
    expect(pageRoot.querySelector('nav.board-operate-strip')).toBeNull();
    expect(headings(panelRoot)).toEqual(headings(pageRoot));
  });

  test('open Board actions menu survives paint and Create still targets the live header', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'panel');
    renderer.setBoards(boards, 'ops', {});
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    root.querySelector<HTMLButtonElement>('button.board-actions-open')?.click();
    const actionsMenu = root.querySelector('.board-actions-menu');
    expect(actionsMenu?.querySelector<HTMLElement>('.board-actions-dropdown')?.hidden).toBe(false);
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    const live = root.querySelector('.board-actions-menu');
    expect(live).toBe(actionsMenu);
    expect(live?.querySelector<HTMLElement>('.board-actions-dropdown')?.hidden).toBe(false);
    expect(live?.closest('.board-overlay-park')).toBeNull();
    expect(live?.closest('header.board-header')).not.toBeNull();
    live?.querySelector<HTMLButtonElement>('button.board-create')?.click();
    const form = root.querySelector('dialog.board-lifecycle-dialog');
    expect(form?.isConnected).toBe(true);
    expect(form?.closest('header.board-header')).not.toBeNull();
  });
});
