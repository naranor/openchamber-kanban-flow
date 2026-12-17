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
});
