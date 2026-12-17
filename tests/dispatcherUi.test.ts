import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { BoardState } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  inputEvent,
  installDom,
  openBoardSettings,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import { boardOf, deferred, seedCard } from './support/host.ts';
import { cardNode } from './support/panel.ts';

installDom();

const DISPATCHER_LABELS = [
  'Max concurrent running',
  'Max concurrent per project',
  'Dispatch failure limit',
  'Idle ticks before review',
  'Host call timeout (ms)',
  'Max attachment size (bytes)',
] as const;

function mountedRoot(): HTMLElement {
  const root = document.createElement('div');
  document.body.append(root);
  return root;
}

function settingsDialog(root: HTMLElement): HTMLDialogElement | null {
  return root.querySelector('dialog.board-settings-dialog');
}

function settingsButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...(settingsDialog(root)?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === label,
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`settings button missing: ${label}`);
  }
  return found;
}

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

describe('kanban-18 dispatcher UI', () => {
  test('mounts dispatcher settings inside Board settings disclosure and schedule in detail', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {});
    renderer.renderBoard(
      {
        ...boardOf(seedCard('a', 'todo', 'A', undefined, 'proj')),
        maxConcurrentRunningPerProject: 2,
      },
      UNUSED_HANDLERS,
    );
    const filters = root.querySelector('section.board-filters');
    expect(filters).not.toBeNull();
    expect(filters?.querySelector('button.board-settings-open')).toBeNull();
    expect(root.querySelector('button.board-actions-open')?.textContent).toBe('Board actions');
    const boardSettings = filters?.querySelector(
      'dialog.board-chrome-dialog.board-settings-dialog',
    );
    expect(boardSettings).not.toBeNull();
    expect(boardSettings?.hasAttribute('open')).toBe(false);
    expect(filters?.querySelector('details.board-settings')).toBeNull();
    const settings = boardSettings?.querySelector('section.board-dispatcher-settings');
    expect(settings).not.toBeNull();
    const controls = filters?.querySelector('.board-filters-controls');
    expect(controls?.nextElementSibling?.className).toBe('board-filters-messages');
    expect(controls?.nextElementSibling?.nextElementSibling).toBe(boardSettings ?? null);
    expect(controls?.querySelector('section.board-dispatcher-settings')).toBeNull();
    openBoardSettings(root);
    expect(boardSettings?.hasAttribute('open')).toBe(true);
    expect(settings?.textContent).toContain(
      'Global concurrent cap is required for claiming when a per-project cap is set.',
    );

    cardNode(root, 'a').click();
    expect(root.querySelector('section.card-schedule')).not.toBeNull();
    expect(root.querySelector('section.card-schedule .card-schedule-input')).not.toBeNull();
    expect(root.querySelector('section.card-schedule')?.textContent).toContain('Schedule');
    expect(root.querySelector('section.card-schedule')?.textContent).not.toContain('ISO');
  });

  test('empty dispatcher fields mean unset and save null', async () => {
    const root = mountedRoot();
    const calls: Array<{ readonly maxConcurrentRunning: number | null }> = [];
    let board: BoardState = { ...boardOf(seedCard('a', 'todo', 'A')), maxConcurrentRunning: 4 };
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(board, {
      ...UNUSED_HANDLERS,
      onSetBoardDispatcherSettings: (input) => {
        calls.push(input);
        if (input.maxConcurrentRunning === null) {
          const { maxConcurrentRunning: _dropped, ...rest } = board;
          board = rest;
        }
        return Promise.resolve(board);
      },
    });
    openBoardSettings(root);
    for (const label of DISPATCHER_LABELS) {
      const input = dispatcherInput(root, label);
      const note = input.parentElement?.querySelector('.oc-sdk-field-note');
      if (!(note instanceof HTMLElement)) {
        throw new Error(`unset hint missing: ${label}`);
      }
      expect(note.hidden).toBe(false);
      expect(note.textContent).toContain('unset');
    }
    const max = dispatcherInput(root, 'Max concurrent running');
    max.value = '   ';
    max.dispatchEvent(inputEvent());
    settingsButton(root, 'Save dispatcher settings').click();
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.maxConcurrentRunning).toBeNull();
    expect(board.maxConcurrentRunning).toBeUndefined();
  });

  test('a bad dispatcher integer names the visible label', async () => {
    const root = mountedRoot();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'A')), UNUSED_HANDLERS);
    openBoardSettings(root);
    const max = dispatcherInput(root, 'Max concurrent running');
    max.value = 'abc';
    max.dispatchEvent(inputEvent());
    settingsButton(root, 'Save dispatcher settings').click();
    await settle();
    const error = root.querySelector('.board-dispatcher-settings-error');
    const text = error?.textContent ?? '';
    expect(text).toContain('Max concurrent running');
    expect(text).not.toContain('maxConcurrentRunning');
    expect(
      error?.getAttribute('role') === 'alert' || max.getAttribute('aria-invalid') === 'true',
    ).toBe(true);
  });

  test('cancel and backdrop discard unsaved dispatcher drafts', async () => {
    const root = mountedRoot();
    const calls: unknown[] = [];
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(
      { ...boardOf(seedCard('a', 'todo', 'A')), maxConcurrentRunning: 5000 },
      {
        ...UNUSED_HANDLERS,
        onSetBoardDispatcherSettings: (input) => {
          calls.push(input);
          return Promise.resolve(boardOf(seedCard('a', 'todo', 'A')));
        },
      },
    );
    openBoardSettings(root);
    const claim = dispatcherInput(root, 'Max concurrent running');
    claim.value = '9999';
    claim.dispatchEvent(inputEvent());
    settingsButton(root, 'Cancel').click();
    expect(settingsDialog(root)?.hasAttribute('open')).toBe(false);
    expect(calls).toEqual([]);
    openBoardSettings(root);
    expect(dispatcherInput(root, 'Max concurrent running').value).toBe('5000');

    const again = dispatcherInput(root, 'Max concurrent running');
    again.value = '1111';
    again.dispatchEvent(inputEvent());
    settingsDialog(root)?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(settingsDialog(root)?.hasAttribute('open')).toBe(false);
    expect(calls).toEqual([]);
    openBoardSettings(root);
    expect(dispatcherInput(root, 'Max concurrent running').value).toBe('5000');
  });

  test('cancel during save ignores the stale result and stays enabled', async () => {
    const root = mountedRoot();
    const gate = deferred<BoardState>();
    const board: BoardState = {
      ...boardOf(seedCard('a', 'todo', 'A')),
      maxConcurrentRunning: 5000,
    };
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(board, {
      ...UNUSED_HANDLERS,
      onSetBoardDispatcherSettings: () => gate.promise,
    });
    openBoardSettings(root);
    const claim = dispatcherInput(root, 'Max concurrent running');
    claim.value = '9999';
    claim.dispatchEvent(inputEvent());
    settingsButton(root, 'Save dispatcher settings').click();
    const cancel = settingsButton(root, 'Cancel');
    expect(cancel.disabled).toBe(false);
    cancel.click();
    expect(settingsDialog(root)?.hasAttribute('open')).toBe(false);
    gate.resolve({ ...board, maxConcurrentRunning: 9999 });
    await settle();
    expect(settingsDialog(root)?.hasAttribute('open')).toBe(false);
    openBoardSettings(root);
    expect(dispatcherInput(root, 'Max concurrent running').value).toBe('5000');
  });

  test('Apply autonomy profile writes four fields and leaves project draft', async () => {
    const root = mountedRoot();
    let board: BoardState = boardOf(seedCard('a', 'todo', 'A'));
    let applyCalls = 0;
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(board, {
      ...UNUSED_HANDLERS,
      onApplyAutonomyProfile: () => {
        applyCalls += 1;
        board = {
          ...board,
          maxConcurrentRunning: 5,
          waitingInputPollSeconds: 10,
          dispatchFailureLimit: 3,
          reviewPolicy: 'agent-review',
        };
        return Promise.resolve(board);
      },
    });
    openBoardSettings(root);
    expect(dispatcherInput(root, 'Default project').value).toBe('');
    settingsButton(root, 'Apply autonomy profile').click();
    await settle();
    expect(applyCalls).toBe(1);
    expect(dispatcherInput(root, 'Max concurrent running').value).toBe('5');
    expect(dispatcherInput(root, 'Waiting-input poll interval (seconds)').value).toBe('10');
    expect(dispatcherInput(root, 'Dispatch failure limit').value).toBe('3');
    expect(dispatcherInput(root, 'Review policy').value).toBe('agent-review');
    expect(dispatcherInput(root, 'Default project').value).toBe('');
  });

  test('dispatcher groups caps and attachment size and omits claim hold', () => {
    const root = mountedRoot();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'A')), UNUSED_HANDLERS);
    openBoardSettings(root);
    const section = root.querySelector('section.board-dispatcher-settings');
    const concurrency = section?.querySelector('[data-dispatcher-group="concurrency"]');
    const claim = section?.querySelector('[data-dispatcher-group="claim-hold"]');
    const attachment = section?.querySelector('[data-dispatcher-group="attachment-size"]');
    expect(concurrency?.textContent).toContain('Max concurrent running');
    expect(concurrency?.textContent).toContain('Max concurrent per project');
    expect(section?.textContent).not.toContain('Claim hold');
    expect(claim).toBeNull();
    expect(attachment?.querySelector('.oc-sdk-field-note')?.textContent?.toLowerCase()).toContain(
      'bytes',
    );
    expect(dispatcherInput(root, 'Max attachment size (bytes)').value).toBe('');
    expect(dispatcherInput(root, 'Max concurrent running').value).toBe('');
  });

  test('CSS includes dispatcher and schedule selectors', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    expect(css).toContain('.board-dispatcher-settings');
    expect(css).toContain('.board-settings-dialog');
    expect(css).toContain('.card-gate-dialog');
    expect(css).toContain('.card-detail-primary');
    expect(css).toContain('.card-schedule');
  });
});
