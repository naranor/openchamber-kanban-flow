import { beforeAll, describe, expect, test } from 'bun:test';
import type { SetBoardFiltersInput, TaskCard } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  errorMessage,
  headings,
  installDom,
  NO_RETRY,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import { boardOf, boardWithFilters, boardWithLabel, seedCard } from './support/host.ts';
import {
  cardNode,
  columnNode,
  dragEvent,
  dragStub,
  keydown,
  panel,
  panelButton,
} from './support/panel.ts';

beforeAll(installDom);

const COMMENT_ISO = '2026-12-04T10:30:00.000Z';

function setup(...tasks: TaskCard[]) {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  renderer.renderBoard(boardWithLabel('Ann', ...tasks), UNUSED_HANDLERS);
  return { root, renderer };
}

function comment(text: string, createdAtIso: string) {
  return { author: 'Ann', authorKind: 'human' as const, text, createdAtIso };
}

describe('column header semantics', () => {
  test('heading holds title and count, column is labelled by it, plus names its column', () => {
    const { root } = setup(seedCard('a', 'todo'));

    expect(headings(root)[1]).toBe('To Do 1');
    const column = columnNode(root, 'todo');
    const heading = column.querySelector('h2.board-column-heading');
    expect(heading?.querySelector('.board-column-title')?.textContent).toBe('To Do');
    expect(heading?.querySelector('.board-column-count')?.textContent).toBe('1');
    expect(column.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
    const add = column.querySelector('.board-column-header button');
    expect(add?.textContent).toBe('+');
    expect(add?.getAttribute('aria-label')).toBe('Add card to To Do');
    expect(column.querySelector('.board-column-dot')?.getAttribute('aria-hidden')).toBe('true');
  });

  test('the row is a labelled region', () => {
    const { root } = setup();

    const row = root.querySelector('.board-columns');
    expect(row?.getAttribute('role')).toBe('region');
    expect(row?.getAttribute('aria-label')).toBe('Kanban board');
  });

  test('empty column invitation is a DOM node and a populated column omits it', () => {
    const { root } = setup(seedCard('a', 'todo', 'Alpha'));
    const populated = columnNode(root, 'todo').querySelector('.board-cards');
    expect(populated?.querySelector('.board-column-empty')).toBeNull();
    expect(populated?.textContent).not.toContain('No cards. Drag one here or press +');
    const empty = columnNode(root, 'ready').querySelector('.board-cards .board-column-empty');
    expect(empty?.textContent).toBe('No cards. Drag one here or press +');
    expect(empty?.hasAttribute('aria-hidden')).toBe(false);
  });

  test('a column emptied only by filters says so and offers clear; a truly empty column still invites a card', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const filterCalls: SetBoardFiltersInput[] = [];
    const board = boardWithFilters({ search: 'missing' }, seedCard('a', 'todo', 'Alpha'));
    renderer.renderBoard(board, {
      ...UNUSED_HANDLERS,
      onSetBoardFilters: (input) => {
        filterCalls.push(input);
        return Promise.resolve(board);
      },
    });

    const hidden = columnNode(root, 'todo').querySelector('.board-cards .board-column-empty');
    expect(hidden?.textContent).toContain('Filters hide cards');
    expect(hidden?.textContent).not.toContain('Drag one here or press +');
    hidden?.querySelector('button')?.click();
    await settle();
    expect(filterCalls).toEqual([{ search: '', assigneeProjectId: null, tenant: null }]);

    const vacant = columnNode(root, 'ready').querySelector('.board-cards .board-column-empty');
    expect(vacant?.textContent).toBe('No cards. Drag one here or press +');
  });
});

describe('card footer', () => {
  test('a bare card paints its title only', () => {
    const { root } = setup(seedCard('a', 'todo', 'Alpha'));

    expect(cardNode(root, 'a').textContent).toBe('Alpha');
    expect(cardNode(root, 'a').querySelector('.board-card-meta')).toBeNull();
  });

  test('priority, assignee name, comment count, and child progress paint in order, and 0 children omits progress', () => {
    const card: TaskCard = {
      ...seedCard('a', 'todo', 'Alpha', [comment('one', COMMENT_ISO)], 'p1'),
      priority: 2,
    };
    const { root, renderer } = setup(
      card,
      seedCard('d', 'done', 'Child Done', undefined, undefined, ['a']),
      seedCard('e', 'todo', 'Child Open', undefined, undefined, ['a']),
      seedCard('bare', 'todo', 'Bare'),
      seedCard('bare-child', 'todo', 'Bare Child', undefined, undefined, ['bare']),
    );
    renderer.setProjects({
      status: 'ready',
      projects: [{ id: 'p1', name: 'App', directory: '/app' }],
    });

    const facts = [...cardNode(root, 'a').querySelectorAll('.board-card-meta > span')].map(
      (node) => node.textContent,
    );
    expect(facts).toEqual(['Priority 2', 'App', '1 comment', '1/2 children']);
    expect(cardNode(root, 'a').querySelector('.board-card-children')?.getAttribute('title')).toBe(
      '1 of 2 children closed',
    );

    const bareFacts = [...cardNode(root, 'bare').querySelectorAll('.board-card-meta > span')].map(
      (node) => node.textContent,
    );
    expect(bareFacts).toEqual(['0/1 children']);
    expect(
      cardNode(root, 'bare').querySelector('.board-card-children')?.getAttribute('title'),
    ).toBe('0 of 1 children closed');
    expect(cardNode(root, 'd').querySelector('.board-card-children')).toBeNull();
  });

  test('tile shows block retry count when the card has one', () => {
    const card: TaskCard = {
      ...seedCard('a', 'blocked', 'Alpha'),
      blockRetryCount: 3,
      blockReason: 'wait',
      blockType: 'needs_input',
    };
    const { root } = setup(card);
    expect(cardNode(root, 'a').querySelector('.board-card-block-retry')?.textContent).toBe(
      'Block retry count: 3',
    );
  });

  test('plural comment count and a project that is not listed paints no assignee', () => {
    const card = seedCard(
      'a',
      'todo',
      'Alpha',
      [comment('one', COMMENT_ISO), comment('two', COMMENT_ISO)],
      'gone',
    );
    const { root } = setup(card);

    const node = cardNode(root, 'a');
    expect(node.querySelector('.board-card-comments')?.textContent).toBe('2 comments');
    expect(node.querySelector('.board-card-assignee')).toBeNull();
  });

  test('projects that arrive after the first paint fill the assignee in place', () => {
    const { root, renderer } = setup(seedCard('a', 'todo', 'Alpha', undefined, 'p1'));
    expect(cardNode(root, 'a').querySelector('.board-card-assignee')).toBeNull();

    renderer.setProjects({
      status: 'ready',
      projects: [{ id: 'p1', name: 'App', directory: '/app' }],
    });

    expect(cardNode(root, 'a').querySelector('.board-card-assignee')?.textContent).toBe('App');
  });

  test('the opened card is marked current and the others are not', () => {
    const { root } = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));

    cardNode(root, 'a').click();

    expect(cardNode(root, 'a').getAttribute('aria-current')).toBe('true');
    expect(cardNode(root, 'b').getAttribute('aria-current')).toBeNull();
  });
});

describe('Escape closes the innermost layer', () => {
  test('closes the detail in view mode', () => {
    const { root } = setup(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    expect(panel(root)).not.toBeNull();

    keydown(root, 'Escape');

    expect(panel(root)).toBeNull();
  });

  test('keeps the detail while edit mode holds a draft', () => {
    const { root } = setup(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();

    keydown(root, 'Escape');

    expect(panel(root)).not.toBeNull();
  });

  test('closes the create form before the detail', () => {
    const { root } = setup(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    root.querySelector<HTMLButtonElement>('.board-column-header button')?.click();
    expect(root.querySelector('.board-card-form')).not.toBeNull();

    keydown(root, 'Escape');

    expect(root.querySelector('.board-card-form')).toBeNull();
    expect(panel(root)).not.toBeNull();
  });

  test('other keys do nothing', () => {
    const { root } = setup(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    keydown(root, 'a');

    expect(panel(root)).not.toBeNull();
  });
});

describe('drag feedback', () => {
  test('a valid column lights up on dragover and clears on leave and drop', () => {
    const { root } = setup(seedCard('a', 'todo'));
    const stub = dragStub();
    cardNode(root, 'a').dispatchEvent(dragEvent('dragstart', stub));
    const target = columnNode(root, 'ready');

    target.dispatchEvent(dragEvent('dragover', stub));
    expect(target.classList.contains('is-drop-target')).toBe(true);

    target.dispatchEvent(dragEvent('dragleave', stub));
    expect(target.classList.contains('is-drop-target')).toBe(false);

    target.dispatchEvent(dragEvent('dragover', stub));
    target.dispatchEvent(dragEvent('drop', stub));
    expect(root.querySelector('.is-drop-target')).toBeNull();
  });

  test('the source column and a foreign drag do not light up', () => {
    const { root } = setup(seedCard('a', 'todo'));
    const stub = dragStub();
    cardNode(root, 'a').dispatchEvent(dragEvent('dragstart', stub));

    columnNode(root, 'todo').dispatchEvent(dragEvent('dragover', stub));
    columnNode(root, 'ready').dispatchEvent(dragEvent('dragover', dragStub([['text/plain', 'x']])));

    expect(root.querySelector('.is-drop-target')).toBeNull();
  });

  test('the dragged card is styled after the drag starts and cleared at the end', async () => {
    const { root } = setup(seedCard('a', 'todo'));
    const node = cardNode(root, 'a');

    node.dispatchEvent(dragEvent('dragstart', dragStub()));
    expect(node.classList.contains('is-dragging')).toBe(false);
    await settle();
    expect(node.classList.contains('is-dragging')).toBe(true);

    node.dispatchEvent(dragEvent('dragend', null));
    expect(node.classList.contains('is-dragging')).toBe(false);
  });
});

describe('comment time and load error', () => {
  test('a date shows localized with the stored value in the title', () => {
    const { root } = setup(seedCard('a', 'todo', 'Alpha', [comment('hello', COMMENT_ISO)]));
    cardNode(root, 'a').click();

    const time = root.querySelector('time.card-comment-time');
    expect(time?.getAttribute('datetime')).toBe(COMMENT_ISO);
    expect(time?.getAttribute('title')).toBe(COMMENT_ISO);
    expect(time?.textContent).not.toBe(COMMENT_ISO);
    expect(time?.textContent?.length ?? 0).toBeGreaterThan(0);
  });

  test('a stored value that is not a date stays as stored', () => {
    const { root } = setup(seedCard('a', 'todo', 'Alpha', [comment('hello', 'T1')]));
    cardNode(root, 'a').click();

    expect(root.querySelector('time.card-comment-time')?.textContent).toBe('T1');
  });

  test('a load error is an alert', () => {
    const root = rootWithId();
    new SurfaceRenderer(root, 'page').renderError('load boom', NO_RETRY);

    const node = root.querySelector('.board-error');
    expect(node?.getAttribute('role')).toBe('alert');
    expect(errorMessage(root)).toBe('load boom');
  });

  test('board with no tasks has seven default columns and eight when showArchived is enabled', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);

    expect(root.querySelectorAll('section.board-column')).toHaveLength(7);

    renderer.renderBoard({ ...boardOf(), filters: { showArchived: true } }, UNUSED_HANDLERS);
    expect(root.querySelectorAll('section.board-column')).toHaveLength(8);
  });
});
