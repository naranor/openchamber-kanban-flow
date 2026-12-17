import { beforeAll, describe, expect, test } from 'bun:test';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  errorMessage,
  headings,
  inputEvent,
  installDom,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import { boardOf, boardWithFilters, type FakeHost, fakeHost, seedCard } from './support/host.ts';
import { cardNode, panelButton, panelField } from './support/panel.ts';

beforeAll(installDom);

async function mount(fake: FakeHost) {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const ready = createBoardReady(renderer, { surface: 'panel' });
  await ready(fake.host);
  return { root, ready, renderer };
}

function seededFake(...cards: Parameters<typeof boardOf>): FakeHost {
  return fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(...cards))]]));
}

function plus(root: HTMLElement, columnId: string): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    `section[data-column-id="${columnId}"] .board-column-header button`,
  );
  if (!node) {
    throw new Error(`plus button missing for ${columnId}`);
  }
  return node;
}

function retryButton(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>('.board-error button');
  if (!node) {
    throw new Error('retry button missing');
  }
  return node;
}

function switcherButtons(root: HTMLElement): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('nav.board-switcher button')];
}

describe('focus handling', () => {
  test('opening the create form focuses its title field', async () => {
    const { root } = await mount(seededFake());

    plus(root, 'todo').click();

    expect(document.activeElement).toBe(root.querySelector('.board-card-form .oc-sdk-input'));
  });

  test('a failed create keeps the focus in the title field', async () => {
    const fake = seededFake();
    const { root } = await mount(fake);
    plus(root, 'todo').click();
    const input = root.querySelector<HTMLInputElement>('.board-card-form .oc-sdk-input');
    if (!input) {
      throw new Error('title input missing');
    }
    input.value = 'Broken';
    input.dispatchEvent(inputEvent());
    fake.nextServiceRequest(async () => ({
      status: 400,
      body: JSON.stringify({ error: 'save boom' }),
    }));

    const create = [...root.querySelectorAll<HTMLButtonElement>('.board-card-form button')].find(
      (node) => node.textContent === 'Create',
    );
    create?.click();
    await settle();

    expect(root.querySelector('.board-card-form')).not.toBeNull();
    expect(document.activeElement).toBe(root.querySelector('.board-card-form .oc-sdk-input'));
  });

  test('starting an edit focuses the title field of the detail', async () => {
    const { root } = await mount(seededFake(seedCard('a', 'todo', 'Alpha')));
    cardNode(root, 'a').click();

    panelButton(root, 'Edit').click();

    expect(document.activeElement).toBe(panelField(root, 'Title'));
  });

  test('closing the detail returns the focus to its card', async () => {
    const { root } = await mount(seededFake(seedCard('a', 'todo', 'Alpha')));
    cardNode(root, 'a').click();

    panelButton(root, 'Close').click();

    expect(document.activeElement).toBe(cardNode(root, 'a'));
  });
});

describe('column switcher', () => {
  test('paints seven default columns, eight with showArchived, and matches filtered card counts', async () => {
    const { root, renderer } = await mount(
      seededFake(seedCard('a', 'todo'), seedCard('b', 'todo', 'Beta'), seedCard('c', 'done')),
    );

    expect(switcherButtons(root).map((node) => node.textContent)).toEqual([
      'Triage 0',
      'To Do 2',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 1',
    ]);
    expect(root.querySelector('nav.board-switcher')?.getAttribute('aria-label')).toBe('Columns');

    renderer.renderBoard(
      boardWithFilters(
        { showArchived: true },
        seedCard('a', 'todo'),
        seedCard('b', 'todo', 'Beta'),
        seedCard('c', 'done'),
      ),
      UNUSED_HANDLERS,
    );
    expect(switcherButtons(root).map((node) => node.textContent)).toEqual([
      'Triage 0',
      'To Do 2',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 1',
      'Archived 0',
    ]);

    renderer.renderBoard(
      boardWithFilters(
        { search: 'beta' },
        seedCard('a', 'todo'),
        seedCard('b', 'todo', 'Beta'),
        seedCard('c', 'done'),
      ),
      UNUSED_HANDLERS,
    );
    expect(switcherButtons(root).map((node) => node.textContent)).toEqual([
      'Triage 0',
      'To Do 1',
      'Ready 0',
      'Running 0',
      'Blocked 0',
      'Review 0',
      'Done 0',
    ]);
    expect(headings(root)).toEqual(switcherButtons(root).map((node) => node.textContent));
  });

  test('the switcher does not change the column headings', async () => {
    const { root } = await mount(seededFake(seedCard('a', 'todo')));

    expect(headings(root)[1]).toBe('To Do 1');
  });

  test('a button scrolls the row to its column', async () => {
    const { root } = await mount(seededFake());
    const row = root.querySelector<HTMLElement>('.board-columns');
    const section = root.querySelector<HTMLElement>('section[data-column-id="ready"]');
    if (!row || !section) {
      throw new Error('board row missing');
    }
    Object.defineProperty(section, 'offsetLeft', { value: 320 });
    const calls: unknown[] = [];
    row.scrollTo = ((options: unknown) => {
      calls.push(options);
    }) as typeof row.scrollTo;

    switcherButtons(root)[2]?.click();

    expect(calls).toEqual([{ left: 320 }]);
  });

  test('scrolling the row marks the nearest column as current', async () => {
    const { root } = await mount(seededFake());
    const row = root.querySelector<HTMLElement>('.board-columns');
    if (!row) {
      throw new Error('board row missing');
    }
    const sections = [...row.querySelectorAll<HTMLElement>('section.board-column')];
    sections.forEach((section, index) => {
      Object.defineProperty(section, 'offsetLeft', { value: index * 100 });
    });

    row.scrollLeft = 310;
    row.dispatchEvent(new window.Event('scroll'));

    const current = switcherButtons(root).filter(
      (node) => node.getAttribute('aria-current') === 'true',
    );
    expect(current.map((node) => node.dataset.columnId)).toEqual(['running']);
  });
});

describe('retry after a load error', () => {
  test('the button loads the board again and paints it', async () => {
    const fake = seededFake(seedCard('a', 'todo', 'Alpha'));
    fake.nextGet(() => Promise.reject(new Error('load boom')));
    const { root } = await mount(fake);
    expect(errorMessage(root)).toBe('load boom');
    expect(retryButton(root).textContent).toBe('Retry');

    retryButton(root).click();
    await settle();

    expect(root.querySelector('.board-error')).toBeNull();
    expect(headings(root)[1]).toBe('To Do 1');
  });

  test('a second failure paints the error again', async () => {
    const fake = seededFake();
    fake.nextGet(() => Promise.reject(new Error('first')));
    const { root } = await mount(fake);
    fake.nextGet(() => Promise.reject(new Error('second')));

    retryButton(root).click();
    await settle();

    expect(errorMessage(root)).toBe('second');
    expect(retryButton(root).textContent).toBe('Retry');
  });

  test('a renderer without a board paints the error and the retry button only', () => {
    const root = rootWithId();
    let retries = 0;
    new SurfaceRenderer(root, 'page').renderError('load boom', () => {
      retries += 1;
    });

    retryButton(root).click();

    expect(retries).toBe(1);
    expect(root.querySelector('.board-columns')).toBeNull();
  });
});
