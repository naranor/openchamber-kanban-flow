import { beforeAll, describe, expect, test } from 'bun:test';
import {
  BOARD_COLUMN_SELECT_ALL_CLASS,
  BULK_BAR_CLASS,
  BULK_CHECKBOX_CLASS,
} from '../src/ui/bulkCardActions.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, seedCard } from './support/host.ts';
import { cardNode, panel } from './support/panel.ts';

beforeAll(installDom);

describe('bulk card UI on panel', () => {
  test('checkbox toggles selection without opening detail; bar shows actions', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const handlers: BoardHandlers = {
      ...UNUSED_HANDLERS,
      onMoveCard: () => Promise.resolve(boardOf(seedCard('a', 'todo'))),
    };
    renderer.renderBoard(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')), handlers);
    expect(cardNode(root, 'a').querySelector(`input.${BULK_CHECKBOX_CLASS}`)).toBeNull();
    const selectCards = root.querySelector<HTMLButtonElement>('button.board-select-cards');
    expect(selectCards?.textContent).toBe('Select cards');
    selectCards?.click();
    await settle();
    const card = cardNode(root, 'a');
    expect(card.getAttribute('role')).toBe('button');
    expect(card.querySelector('input')).toBeNull();
    const checkbox = card.parentElement?.querySelector<HTMLInputElement>(
      `input.${BULK_CHECKBOX_CLASS}`,
    );
    expect(checkbox).not.toBeNull();
    expect(checkbox?.getAttribute('aria-label')).toBe('Select a');
    checkbox?.click();
    await settle();
    expect(root.querySelector(`.${BULK_BAR_CLASS}`)?.textContent).toContain('selected');
    expect(panel(root)).toBeNull();
    cardNode(root, 'a').click();
    await settle();
    expect(panel(root)).not.toBeNull();
  });

  test('bulk bar uses Clear selection, one primary, and a destructive delete', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
    await checkCards(root, 'a');
    const labels = barButtons(root).map((button) => button.textContent);
    expect(labels).toContain('Clear selection');
    expect(labels).not.toContain('Done');
    expect(barButton(root, 'Change status').dataset.variant).toBe('default');
    expect(barButton(root, 'Delete').dataset.variant).toBe('destructive');
    expect(barButton(root, 'Archive').dataset.variant).toBe('ghost');
    expect(barButton(root, 'Change project').dataset.variant).toBe('ghost');
    barButton(root, 'Clear selection').click();
    await settle();
    expect(root.querySelector(`.${BULK_BAR_CLASS}`)).toBeNull();
  });

  test('selecting Ready does not move until Apply', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const moves: string[] = [];
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), {
      ...UNUSED_HANDLERS,
      onMoveCard: (cardId) => {
        moves.push(cardId);
        return Promise.resolve(boardOf(seedCard('a', 'ready', 'Alpha')));
      },
    });
    await checkCards(root, 'a');
    barButton(root, 'Change status').click();
    const select = columnSelect(root);
    select.value = 'ready';
    select.dispatchEvent(new window.Event('change'));
    await settle();
    expect(moves).toEqual([]);
    expect(root.querySelector('.board-bulk-panel textarea')).toBeNull();
    panelButton(root, 'Apply').click();
    await settle();
    expect(moves).toEqual(['a']);
  });

  test('bulk complete panel is named and focused', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
    await checkCards(root, 'a');
    barButton(root, 'Change status').click();
    const select = columnSelect(root);
    select.value = 'done';
    select.dispatchEvent(new window.Event('change'));
    expect(root.querySelector('.board-bulk-panel textarea')).toBeNull();
    panelButton(root, 'Apply').click();
    const panel = root.querySelector('.board-bulk-panel');
    if (!(panel instanceof HTMLElement)) {
      throw new Error('bulk complete panel missing');
    }
    expect(panel.getAttribute('role')).toBe('dialog');
    const labelledBy = panel.getAttribute('aria-labelledby');
    const name =
      panel.getAttribute('aria-label') ??
      (labelledBy === null ? null : panel.ownerDocument.getElementById(labelledBy)?.textContent);
    expect(name).toContain('Complete');
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  test('pressed Select cards is not a busy ellipsis', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
    root.querySelector<HTMLButtonElement>('button.board-select-cards')?.click();
    await settle();
    const pressed = root.querySelector<HTMLButtonElement>('button.board-select-cards');
    expect(pressed?.getAttribute('aria-pressed')).toBe('true');
    expect(pressed?.textContent).not.toBe('Selecting…');
    expect(pressed?.textContent).toBe('Selecting cards');
  });

  test('column select-all selects visible cards and clears only that column', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(
      boardOf(seedCard('a', 'todo', 'A'), seedCard('b', 'todo', 'B'), seedCard('c', 'ready', 'C')),
      UNUSED_HANDLERS,
    );
    expect(root.querySelector(`input.${BOARD_COLUMN_SELECT_ALL_CLASS}`)).toBeNull();
    root.querySelector<HTMLButtonElement>('button.board-select-cards')?.click();
    await settle();
    const todoHeader = root.querySelector(
      'section.board-column[data-column-id="todo"] .board-column-header',
    );
    const readyHeader = root.querySelector(
      'section.board-column[data-column-id="ready"] .board-column-header',
    );
    const todoSelectAll = todoHeader?.querySelector<HTMLInputElement>(
      `input.${BOARD_COLUMN_SELECT_ALL_CLASS}`,
    );
    const readySelectAll = readyHeader?.querySelector<HTMLInputElement>(
      `input.${BOARD_COLUMN_SELECT_ALL_CLASS}`,
    );
    expect(todoSelectAll?.getAttribute('aria-label')).toBe('Select all cards in To Do');
    expect(readySelectAll).not.toBeNull();
    todoSelectAll?.click();
    await settle();
    expect(root.querySelector(`.${BULK_BAR_CLASS}`)?.textContent).toContain('2 selected');
    expect(
      cardNode(root, 'a').parentElement?.querySelector<HTMLInputElement>(
        `input.${BULK_CHECKBOX_CLASS}`,
      )?.checked,
    ).toBe(true);
    expect(
      cardNode(root, 'b').parentElement?.querySelector<HTMLInputElement>(
        `input.${BULK_CHECKBOX_CLASS}`,
      )?.checked,
    ).toBe(true);
    const readySelectAllFresh = root
      .querySelector('section.board-column[data-column-id="ready"] .board-column-header')
      ?.querySelector<HTMLInputElement>(`input.${BOARD_COLUMN_SELECT_ALL_CLASS}`);
    readySelectAllFresh?.click();
    await settle();
    expect(root.querySelector(`.${BULK_BAR_CLASS}`)?.textContent).toContain('3 selected');
    const todoSelectAllAfter = root
      .querySelector('section.board-column[data-column-id="todo"] .board-column-header')
      ?.querySelector<HTMLInputElement>(`input.${BOARD_COLUMN_SELECT_ALL_CLASS}`);
    todoSelectAllAfter?.click();
    await settle();
    expect(root.querySelector(`.${BULK_BAR_CLASS}`)?.textContent).toContain('1 selected');
    expect(
      cardNode(root, 'c').parentElement?.querySelector<HTMLInputElement>(
        `input.${BULK_CHECKBOX_CLASS}`,
      )?.checked,
    ).toBe(true);
  });

  test('status chooser omits Running and Review', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
    await checkCards(root, 'a');
    barButton(root, 'Change status').click();
    const options = [...columnSelect(root).querySelectorAll('option')].map(
      (option) => option.textContent,
    );
    expect(options).not.toContain('Running');
    expect(options).not.toContain('Review');
    expect(options).toContain('Done');
    expect(options).toContain('Blocked');
  });

  test('blank bulk summary shows an inline alert and does not call window.alert', async () => {
    await withoutWindowAlert(async (alerts) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), {
        ...UNUSED_HANDLERS,
        onCompleteCard: () => Promise.resolve(boardOf(seedCard('a', 'done', 'Alpha'))),
      });
      await checkCards(root, 'a');
      barButton(root, 'Change status').click();
      chooseColumn(root, 'done');
      panelButton(root, 'Confirm complete').click();
      expect(root.querySelector('.board-bulk-panel [role="alert"]')?.textContent).toBe(
        'Summary required for Alpha',
      );
      expect(alerts).toEqual([]);
      expect(root.querySelector('.board-bulk-panel')).not.toBeNull();
    });
  });

  test('reused bulk summaries show the shared-summary alert inline', async () => {
    await withoutWindowAlert(async (alerts) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.renderBoard(
        boardOf(seedCard('a', 'todo', 'Alpha'), seedCard('b', 'todo', 'Beta')),
        UNUSED_HANDLERS,
      );
      await checkCards(root, 'a', 'b');
      barButton(root, 'Change status').click();
      chooseColumn(root, 'done');
      const areas = [...root.querySelectorAll<HTMLTextAreaElement>('.board-bulk-panel textarea')];
      for (const area of areas) {
        area.value = 'same';
        area.dispatchEvent(inputEvent());
      }
      panelButton(root, 'Confirm complete').click();
      expect(root.querySelector('.board-bulk-panel [role="alert"]')?.textContent).toBe(
        'Cannot complete multiple cards with the same summary',
      );
      expect(alerts).toEqual([]);
    });
  });

  test('blank bulk block reason shows an inline alert', async () => {
    await withoutWindowAlert(async (alerts) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
      await checkCards(root, 'a');
      barButton(root, 'Change status').click();
      chooseColumn(root, 'blocked');
      panelButton(root, 'Confirm block').click();
      expect(root.querySelector('.board-bulk-panel [role="alert"]')?.textContent).toBe(
        'Block reason is required',
      );
      expect(alerts).toEqual([]);
      expect(root.querySelector('.board-bulk-panel')).not.toBeNull();
    });
  });

  test('a scripted review status apply refuses inline and moves nothing', async () => {
    await withoutWindowAlert(async (alerts) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      const moves: string[] = [];
      renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), {
        ...UNUSED_HANDLERS,
        onMoveCard: (cardId) => {
          moves.push(cardId);
          return Promise.resolve(boardOf(seedCard('a', 'review', 'Alpha')));
        },
      });
      await checkCards(root, 'a');
      barButton(root, 'Change status').click();
      const select = columnSelect(root);
      const option = document.createElement('option');
      option.value = 'review';
      option.textContent = 'Review';
      select.append(option);
      select.value = 'review';
      select.dispatchEvent(new window.Event('change'));
      panelButton(root, 'Apply').click();
      await settle();
      expect(moves).toEqual([]);
      expect(root.querySelector('.board-bulk-alert')?.textContent).toBe(
        'Use card detail to request or move to review',
      );
      expect(alerts).toEqual([]);
    });
  });

  test('bulk complete summary draft survives an unrelated paint', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const board = boardOf(seedCard('a', 'todo', 'Alpha'));
    renderer.renderBoard(board, UNUSED_HANDLERS);
    await checkCards(root, 'a');
    barButton(root, 'Change status').click();
    chooseColumn(root, 'done');
    const area = root.querySelector<HTMLTextAreaElement>('.board-bulk-panel textarea');
    if (area === null) {
      throw new Error('summary missing');
    }
    area.value = 'shipped';
    area.dispatchEvent(inputEvent());
    renderer.renderBoard(board, UNUSED_HANDLERS);
    await settle();
    const live = root.querySelector('.board-bulk-panel');
    expect(live).not.toBeNull();
    expect(live?.closest('.board-overlay-park')).toBeNull();
    expect(live?.querySelector('textarea')?.value).toBe('shipped');
  });

  test('delete confirms in chrome with both titles and Cancel deletes nothing', async () => {
    await withoutWindowConfirm(async (confirms) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      const deletedBatches: string[][] = [];
      const board = boardOf(seedCard('a', 'todo', 'Alpha'), seedCard('b', 'todo', 'Beta'));
      renderer.renderBoard(board, {
        ...UNUSED_HANDLERS,
        onDeleteCards: (cardIds) => {
          deletedBatches.push([...cardIds]);
          return Promise.resolve(board);
        },
      });
      await checkCards(root, 'a', 'b');
      barButton(root, 'Delete').click();
      await settle();
      const dialog = root.querySelector('dialog.board-confirm-dialog');
      expect(dialog?.textContent).toContain('Alpha');
      expect(dialog?.textContent).toContain('Beta');
      expect(dialog?.textContent).toContain('cannot be undone');
      expect(confirms).toEqual([]);
      dialogButton(dialog, 'Cancel').click();
      await settle();
      expect(deletedBatches).toEqual([]);
      barButton(root, 'Delete').click();
      await settle();
      const again = root.querySelector('dialog.board-confirm-dialog');
      dialogButton(again, 'Delete').click();
      await settle();
      expect(deletedBatches).toEqual([['a', 'b']]);
    });
  });

  test('archive confirms restore copy and Cancel moves nothing', async () => {
    await withoutWindowConfirm(async (confirms) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      const moves: Array<{ cardId: string; columnId: string }> = [];
      const board = boardOf(seedCard('a', 'todo', 'Alpha'), seedCard('b', 'todo', 'Beta'));
      renderer.renderBoard(board, {
        ...UNUSED_HANDLERS,
        onMoveCard: (cardId, columnId) => {
          moves.push({ cardId, columnId });
          return Promise.resolve(board);
        },
      });
      await checkCards(root, 'a', 'b');
      barButton(root, 'Archive').click();
      await settle();
      const dialog = root.querySelector('dialog.board-confirm-dialog');
      expect(dialog?.textContent).toContain('Alpha');
      expect(dialog?.textContent).toContain('Beta');
      expect(dialog?.textContent).toContain('can be restored');
      const primary = dialogButton(dialog, 'Archive');
      expect(primary.dataset.variant).toBe('default');
      expect(primary.dataset.variant).not.toBe('destructive');
      expect(confirms).toEqual([]);
      dialogButton(dialog, 'Cancel').click();
      await settle();
      expect(moves).toEqual([]);
      barButton(root, 'Archive').click();
      await settle();
      dialogButton(root.querySelector('dialog.board-confirm-dialog'), 'Archive').click();
      await settle();
      expect(moves).toEqual([
        { cardId: 'a', columnId: 'archived' },
        { cardId: 'b', columnId: 'archived' },
      ]);
    });
  });
});

function dialogButton(dialog: Element | null, label: string): HTMLButtonElement {
  const found = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === label,
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`confirm button missing: ${label}`);
  }
  return found;
}

async function withoutWindowConfirm(
  run: (confirms: readonly string[]) => Promise<void>,
): Promise<void> {
  const confirms: string[] = [];
  const descriptor = Object.getOwnPropertyDescriptor(window, 'confirm');
  Object.defineProperty(window, 'confirm', {
    configurable: true,
    writable: true,
    value: (message?: string) => {
      confirms.push(String(message ?? ''));
      return false;
    },
  });
  try {
    await run(confirms);
  } finally {
    if (descriptor === undefined) {
      Reflect.deleteProperty(window, 'confirm');
    } else {
      Object.defineProperty(window, 'confirm', descriptor);
    }
  }
}

async function withoutWindowAlert(
  run: (alerts: readonly string[]) => Promise<void>,
): Promise<void> {
  const alerts: string[] = [];
  const descriptor = Object.getOwnPropertyDescriptor(window, 'alert');
  Object.defineProperty(window, 'alert', {
    configurable: true,
    writable: true,
    value: (message?: string) => {
      alerts.push(String(message ?? ''));
    },
  });
  try {
    await run(alerts);
  } finally {
    if (descriptor === undefined) {
      Reflect.deleteProperty(window, 'alert');
    } else {
      Object.defineProperty(window, 'alert', descriptor);
    }
  }
}

async function checkCards(root: HTMLElement, ...ids: string[]): Promise<void> {
  root.querySelector<HTMLButtonElement>('button.board-select-cards')?.click();
  await settle();
  for (const id of ids) {
    const box = cardNode(root, id).parentElement?.querySelector<HTMLInputElement>(
      `input.${BULK_CHECKBOX_CLASS}`,
    );
    if (!(box instanceof HTMLInputElement)) {
      throw new Error(`checkbox missing: ${id}`);
    }
    box.click();
    await settle();
  }
}

function barButtons(root: HTMLElement): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>(`.${BULK_BAR_CLASS} button`)];
}

function barButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = barButtons(root).find((button) => button.textContent === label);
  if (found === undefined) {
    throw new Error(`bulk bar button missing: ${label}`);
  }
  return found;
}

function columnSelect(root: HTMLElement): HTMLSelectElement {
  const select = root.querySelector<HTMLSelectElement>('.board-bulk-panel select');
  if (select === null) {
    throw new Error('column select missing');
  }
  return select;
}

function chooseColumn(root: HTMLElement, columnId: string): void {
  const select = columnSelect(root);
  select.value = columnId;
  select.dispatchEvent(new window.Event('change'));
  panelButton(root, 'Apply').click();
}

function panelButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('.board-bulk-panel button')].find(
    (button) => button.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`bulk panel button missing: ${label}`);
  }
  return found;
}
