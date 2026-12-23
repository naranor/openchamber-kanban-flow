import { beforeAll, describe, expect, test } from 'bun:test';
import type { ColumnId } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { headings, inputEvent, installDom, rootWithId, settle } from './support/dom.ts';
import {
  applyBodies,
  boardOf,
  boardWithFilters,
  counterDeps,
  type FakeHost,
  fakeHost,
  seedCard,
} from './support/host.ts';

beforeAll(installDom);

function plus(root: HTMLElement, columnId: ColumnId): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    `section[data-column-id="${columnId}"] .board-column-header button`,
  );
  if (!node) {
    throw new Error(`plus button missing for ${columnId}`);
  }
  return node;
}

function formButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('.board-card-form button')].find(
    (node) => node.textContent === label,
  );
  if (!found) {
    throw new Error(`form button missing: ${label}`);
  }
  return found;
}

function titleInput(root: HTMLElement): HTMLInputElement {
  const node = root.querySelector<HTMLInputElement>('.board-card-form input');
  if (!node) {
    throw new Error('title input missing');
  }
  return node;
}

function type(root: HTMLElement, text: string): void {
  const input = titleInput(root);
  input.value = text;
  input.dispatchEvent(inputEvent());
}

function fieldNote(root: HTMLElement): string {
  const note = root.querySelector('.board-card-form .oc-sdk-field-note');
  return note?.textContent ?? '';
}

function cardIds(root: HTMLElement, columnId: ColumnId): Array<string | null> {
  return [...root.querySelectorAll(`section[data-column-id="${columnId}"] .board-card`)].map(
    (node) => node.getAttribute('data-card-id'),
  );
}

async function mount(fake: FakeHost) {
  const root = rootWithId();
  const ready = createBoardReady(new SurfaceRenderer(root, 'panel'), { surface: 'panel' });
  await ready(fake.host);
  return { root, ready };
}

async function createCardVia(root: HTMLElement, columnId: ColumnId, title: string) {
  plus(root, columnId).click();
  type(root, title);
  formButton(root, 'Create').click();
  await settle();
}

describe('create command', () => {
  test('creates through service apply omitting id and nowIso', async () => {
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf())]]), [], {
      newId: () => 'id-1',
    });
    const { root } = await mount(fake);
    await createCardVia(root, 'todo', 'Write spec');
    expect(cardIds(root, 'ready')).toEqual(['id-1']);
    expect(fake.setCalls).toBe(0);
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: { type: 'createCard', input: { title: 'Write spec', columnId: 'todo' } },
    });
  });

  test('domain blank title keeps the form', async () => {
    const fake = fakeHost();
    const { root } = await mount(fake);
    plus(root, 'todo').click();
    type(root, ' ');
    formButton(root, 'Create').click();
    await settle();
    expect(fieldNote(root)).toBe('Card title is required');
    expect(root.querySelector('.board-card-form')).not.toBeNull();
  });

  test('service apply failure keeps the draft', async () => {
    const fake = fakeHost();
    const { root } = await mount(fake);
    fake.nextServiceRequest(async () => ({
      status: 400,
      body: JSON.stringify({ error: 'quota' }),
    }));
    await createCardVia(root, 'todo', 'Write spec');
    expect(fieldNote(root)).toBe('quota');
    expect(titleInput(root).value).toBe('Write spec');
  });

  test('filtered board still persists created cards through service', async () => {
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardWithFilters({ search: 'other' }, seedCard('a', 'todo', 'Alpha')),
          ),
        ],
      ]),
      [],
      { newId: () => 'id-1' },
    );
    const { root } = await mount(fake);
    await createCardVia(root, 'todo', 'Write spec');
    expect(
      fake
        .serviceBoard()
        ?.tasks.map((task) => task.title)
        .sort(),
    ).toEqual(['Alpha', 'Write spec']);
    expect(headings(root)[1]).toBe('To Do 0');
  });

  test('panel and page omit guest clocks; boardReady has zero saveBoard', async () => {
    const panel = await Bun.file('src/panel.ts').text();
    const page = await Bun.file('src/page.ts').text();
    const renderer = await Bun.file('src/ui/surfaceRenderer.ts').text();
    const ready = await Bun.file('src/ui/boardReady.ts').text();
    for (const source of [panel, page]) {
      expect(source).not.toContain('crypto.randomUUID()');
      expect(source).not.toContain('new Date().toISOString()');
      for (const forbidden of ['saveBoard', '.set(', '.delete(', '.get(']) {
        expect(source).not.toContain(forbidden);
      }
    }
    for (const forbidden of ['saveBoard', '.set(', '.delete(', '.get(']) {
      expect(renderer).not.toContain(forbidden);
    }
    expect(ready).not.toContain('randomUUID');
    expect(ready).not.toContain('toISOString');
    expect(ready.split('saveBoard(').length - 1).toBe(0);
    void counterDeps;
  });
});
