import { describe, expect, test } from 'bun:test';
import type { BoardState } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  inputEvent,
  installDom,
  openBoardSettings,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import { boardOf, seedCard } from './support/host.ts';

installDom();

function dispatcherInput(root: HTMLElement, label: string): HTMLInputElement {
  const field = [
    ...root.querySelectorAll('section.board-dispatcher-settings label.oc-sdk-field'),
  ].find((node) => node.querySelector('.oc-sdk-field-label')?.textContent === label);
  const input = field?.querySelector('input');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`dispatcher field missing: ${label}`);
  }
  return input;
}

describe('dispatch readiness UI', () => {
  test('unset cap is visible outside settings and the default project field saves', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const calls: Array<{ readonly defaultProjectId: string | null }> = [];
    let board: BoardState = boardOf(seedCard('c1', 'ready', 'Go'));
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(board, {
      ...UNUSED_HANDLERS,
      onSetBoardDispatcherSettings: (input) => {
        calls.push(input);
        board =
          input.defaultProjectId === null
            ? board
            : { ...board, defaultProjectId: input.defaultProjectId };
        return Promise.resolve(board);
      },
    });
    const idle = root.querySelector('section.board-dispatch-idle');
    expect(idle).not.toBeNull();
    expect(root.querySelector('dialog.board-settings-dialog')?.contains(idle)).toBe(false);
    expect(idle?.textContent).toContain('Dispatcher is off: maxConcurrentRunning is unset');
    expect(idle?.textContent).toContain('limit unset');

    openBoardSettings(root);
    const field = dispatcherInput(root, 'Default project');
    const note = field.parentElement?.querySelector('.oc-sdk-field-note');
    expect(note?.textContent).toBe('Empty leaves the default project off');
    field.value = 'p1';
    field.dispatchEvent(inputEvent());
    const save = [...root.querySelectorAll('button')].find(
      (button) => button.textContent === 'Save dispatcher settings',
    );
    if (!(save instanceof HTMLButtonElement)) {
      throw new Error('save missing');
    }
    save.click();
    await settle();
    expect(calls[0]?.defaultProjectId).toBe('p1');

    field.value = '   ';
    field.dispatchEvent(inputEvent());
    save.click();
    await settle();
    expect(calls[1]?.defaultProjectId).toBeNull();
  });

  test('waiting key and holder are visible on the board and card', async () => {
    for (const surface of ['panel', 'page'] as const) {
      const root = document.createElement('div');
      document.body.append(root);
      const board: BoardState = {
        ...boardOf(seedCard('b1', 'todo', 'Waiter')),
        resourceLocks: [{ resource: 'image', ownerCardId: 'a' }],
        tasks: [
          seedCard('a', 'todo', 'Owner'),
          {
            ...seedCard('b1', 'todo', 'Waiter'),
            resourceWait: { resource: 'image', ownerCardId: 'a' },
          },
        ],
      };
      const renderer = new SurfaceRenderer(root, surface);
      renderer.renderBoard(board, UNUSED_HANDLERS);
      const idle = root.querySelector('section.board-dispatch-idle');
      expect(idle?.textContent).toContain('b1: Waiting for resource image held by a');
      const card = root.querySelector('[data-card-id="b1"]');
      if (!(card instanceof HTMLElement)) {
        throw new Error('waiting card missing');
      }
      card.click();
      await settle();
      expect(root.textContent).toContain('Waiting for resource image held by a');
      root.remove();
    }
  });

  test('released wait disappears and human input stays visible on both surfaces', async () => {
    for (const surface of ['panel', 'page'] as const) {
      const root = document.createElement('div');
      document.body.append(root);
      const waiting: BoardState = {
        ...boardOf(seedCard('b1', 'todo', 'Waiter')),
        resourceLocks: [{ resource: 'image', ownerCardId: 'a' }],
        tasks: [
          seedCard('a', 'todo', 'Owner'),
          {
            ...seedCard('b1', 'todo', 'Waiter'),
            resourceWait: { resource: 'image', ownerCardId: 'a' },
          },
        ],
      };
      const renderer = new SurfaceRenderer(root, surface);
      renderer.renderBoard(waiting, UNUSED_HANDLERS);
      expect(root.textContent).toContain('Waiting for resource image held by a');
      renderer.renderBoard(
        {
          ...boardOf(seedCard('b1', 'ready', 'Waiter'), seedCard('a', 'done', 'Owner')),
          tasks: [seedCard('a', 'done', 'Owner'), seedCard('b1', 'ready', 'Waiter')],
        },
        UNUSED_HANDLERS,
      );
      expect(root.textContent).not.toContain('Waiting for resource image held by a');
      renderer.renderBoard(
        boardOf({
          ...seedCard('h1', 'blocked', 'Ask'),
          blockType: 'needs_input',
          blockReason: 'which cache should I use',
        }),
        UNUSED_HANDLERS,
      );
      const card = root.querySelector('[data-card-id="h1"]');
      if (!(card instanceof HTMLElement)) {
        throw new Error('human-input card missing');
      }
      card.click();
      await settle();
      expect(root.textContent).toContain('which cache should I use');
      root.remove();
    }
  });

  test('machine failure cause is visible on the card and idle diagnostics', async () => {
    for (const surface of ['panel', 'page'] as const) {
      const root = document.createElement('div');
      document.body.append(root);
      const board: BoardState = {
        ...boardOf({
          ...seedCard('m1', 'blocked', 'Machine'),
          blockType: 'capability',
          blockReason: 'provider quota exhausted',
        }),
        maxConcurrentRunning: 1,
      };
      const renderer = new SurfaceRenderer(root, surface);
      renderer.renderBoard(board, UNUSED_HANDLERS);
      const idle = root.querySelector('section.board-dispatch-idle');
      expect(idle?.textContent).toContain('provider quota exhausted');
      const card = root.querySelector('[data-card-id="m1"]');
      if (!(card instanceof HTMLElement)) {
        throw new Error('machine card missing');
      }
      card.click();
      await settle();
      expect(root.textContent).toContain('provider quota exhausted');
      root.remove();
    }
  });
});
