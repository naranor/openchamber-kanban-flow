import { beforeAll, describe, expect, test } from 'bun:test';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, seedCard } from './support/host.ts';
import { cardNode } from './support/panel.ts';

beforeAll(installDom);

describe('board lifecycle guest chrome', () => {
  test('archive board confirms in chrome and Cancel does not archive', async () => {
    await withoutWindowConfirm(async (confirms) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      let archived = 0;
      renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {
        onArchiveBoard: () => {
          archived += 1;
          return Promise.resolve();
        },
      });
      renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
      root.querySelector<HTMLButtonElement>('button.board-archive')?.click();
      await settle();
      const dialog = root.querySelector('dialog.board-confirm-dialog');
      expect(dialog?.textContent).toContain('Ops');
      expect(dialog?.textContent).toContain('can be restored later');
      const primary = dialogButton(dialog, 'Archive');
      expect(primary.dataset.variant).not.toBe('destructive');
      expect(confirms).toEqual([]);
      dialogButton(dialog, 'Cancel').click();
      await settle();
      expect(archived).toBe(0);
      root.querySelector<HTMLButtonElement>('button.board-archive')?.click();
      await settle();
      dialogButton(root.querySelector('dialog.board-confirm-dialog'), 'Archive').click();
      await settle();
      expect(archived).toBe(1);
    });
  });

  test('archive confirm stays modal across paint and Cancel still resolves', async () => {
    await withoutWindowConfirm(async () => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      let archived = 0;
      renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {
        onArchiveBoard: () => {
          archived += 1;
          return Promise.resolve();
        },
      });
      renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
      root.querySelector<HTMLButtonElement>('button.board-archive')?.click();
      await settle();
      const dialog = root.querySelector('dialog.board-confirm-dialog');
      expect(dialog?.hasAttribute('open')).toBe(true);
      renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
      await settle();
      const live = root.querySelector('dialog.board-confirm-dialog');
      expect(live?.closest('.board-overlay-park')).toBeNull();
      expect(live?.hasAttribute('open')).toBe(true);
      expect(live?.hasAttribute('hidden')).toBe(false);
      dialogButton(live, 'Cancel').click();
      await settle();
      expect(archived).toBe(0);
      expect(root.querySelector('dialog.board-confirm-dialog')).toBeNull();
    });
  });

  test('attachment remove confirms the file name and Cancel removes nothing', async () => {
    await withoutWindowConfirm(async (confirms) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      const removed: Array<[string, string]> = [];
      const card = {
        ...seedCard('a', 'todo', 'Alpha'),
        attachments: [
          {
            id: 'att-1',
            name: 'note.txt',
            relativePath: 'attachments/att-1',
            byteLength: 4,
          },
        ],
      };
      renderer.renderBoard(boardOf(card), {
        ...UNUSED_HANDLERS,
        onRemoveCardAttachment: (cardId, attachmentId) => {
          removed.push([cardId, attachmentId]);
          return Promise.resolve(boardOf(seedCard('a', 'todo', 'Alpha')));
        },
      });
      cardNode(root, 'a').click();
      attachmentRemoveButton(root).click();
      await settle();
      const dialog = root.querySelector('dialog.board-confirm-dialog');
      expect(dialog?.textContent).toContain('note.txt');
      expect(confirms).toEqual([]);
      dialogButton(dialog, 'Cancel').click();
      await settle();
      expect(removed).toEqual([]);
      attachmentRemoveButton(root).click();
      await settle();
      dialogButton(root.querySelector('dialog.board-confirm-dialog'), 'Remove').click();
      await settle();
      expect(removed).toEqual([['a', 'att-1']]);
    });
  });

  test('rejected create stays open with the slug draft and an alert', async () => {
    await withoutWindowAlert(async (alerts) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.setBoards(
        [{ slug: 'default', name: 'Default', description: '', archived: false }],
        'default',
        { onCreateBoard: () => Promise.reject(new Error('Slug is required')) },
      );
      renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
      root.querySelector<HTMLButtonElement>('button.board-create')?.click();
      const dialog = root.querySelector('dialog.board-lifecycle-dialog');
      const slug = dialog?.querySelector<HTMLInputElement>('input[name="slug"]');
      if (slug === undefined || slug === null) {
        throw new Error('slug missing');
      }
      slug.value = 'ops';
      slug.dispatchEvent(inputEvent());
      dialog
        ?.querySelector('form')
        ?.dispatchEvent(new window.Event('submit', { cancelable: true }));
      await settle();
      expect(dialog?.isConnected).toBe(true);
      expect(slug.value).toBe('ops');
      const alert = dialog?.querySelector('[role="alert"]');
      expect(alert?.textContent).toBe('Slug is required');
      expect(slug.getAttribute('aria-invalid')).toBe('true');
      expect(slug.getAttribute('aria-describedby')).toBe(alert?.id ?? 'missing');
      expect(alerts).toEqual([]);
    });
  });

  test('rejected rename keeps the name draft and the dialog across paint', async () => {
    await withoutWindowAlert(async (alerts) => {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {
        onRenameBoard: () => Promise.reject(new Error('Name is required')),
      });
      renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
      root.querySelector<HTMLButtonElement>('button.board-rename')?.click();
      const dialog = root.querySelector('dialog.board-lifecycle-dialog');
      const name = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
      if (name === undefined || name === null || dialog === null) {
        throw new Error('name missing');
      }
      name.value = 'Ops West';
      name.dispatchEvent(inputEvent());
      dialog.querySelector('form')?.dispatchEvent(new window.Event('submit', { cancelable: true }));
      await settle();
      expect(dialog.isConnected).toBe(true);
      expect(name.value).toBe('Ops West');
      expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('Name is required');
      expect(name.getAttribute('aria-invalid')).toBe('true');
      expect(alerts).toEqual([]);
      renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
      await settle();
      expect(dialog.isConnected).toBe(true);
      expect(
        root.querySelector<HTMLInputElement>('dialog.board-lifecycle-dialog input[name="name"]')
          ?.value,
      ).toBe('Ops West');
    });
  });

  test('open Restore board dialog survives paint and Cancel still closes it', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setBoards(
      [
        { slug: 'ops', name: 'Ops', description: '', archived: false },
        { slug: 'old', name: 'Old', description: '', archived: true },
      ],
      'ops',
      {},
    );
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    root.querySelector<HTMLButtonElement>('button.board-restore-open')?.click();
    const dialog = root.querySelector('dialog.board-restore');
    expect(dialog?.hasAttribute('open')).toBe(true);
    expect(dialog?.textContent).toContain('Old');
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    const live = root.querySelector('dialog.board-restore');
    expect(live).toBe(dialog);
    expect(live?.hasAttribute('open')).toBe(true);
    expect(live?.closest('.board-overlay-park')).toBeNull();
    expect(live?.closest('header.board-header')).not.toBeNull();
    dialogButton(live, 'Cancel').click();
    expect(live?.hasAttribute('open')).toBe(false);
  });
});

function attachmentRemoveButton(root: HTMLElement): HTMLButtonElement {
  const found = [
    ...root.querySelectorAll<HTMLButtonElement>('section.card-attachments button'),
  ].find((button) => button.textContent === 'Remove');
  if (found === undefined) {
    throw new Error('Remove missing');
  }
  return found;
}

function dialogButton(dialog: Element | null, label: string): HTMLButtonElement {
  const found = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === label,
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`confirm button missing: ${label}`);
  }
  return found;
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
