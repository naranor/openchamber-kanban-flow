import { beforeAll, describe, expect, test } from 'bun:test';
import { openChromeConfirm } from '../src/ui/chromeConfirm.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, boardWithLabel, seedCard } from './support/host.ts';
import { cardNode } from './support/panel.ts';

beforeAll(installDom);

const BOARDS = [
  { slug: 'default', name: 'Default', description: '', archived: false },
  { slug: 'ops', name: 'Ops', description: '', archived: false },
];

const QUIET_VARIANTS = new Set(['ghost', 'secondary']);

function expectSdkButton(button: HTMLButtonElement | null | undefined): void {
  expect(button).not.toBeNull();
  expect(button?.classList.contains('oc-sdk-btn')).toBe(true);
}

function expectSdkSelectTrigger(button: HTMLButtonElement | null | undefined): void {
  expect(button).not.toBeNull();
  expect(button?.classList.contains('oc-sdk-trigger')).toBe(true);
}

function buttonBySelector(
  root: ParentNode | null | undefined,
  selector: string,
): HTMLButtonElement | null {
  return root?.querySelector<HTMLButtonElement>(selector) ?? null;
}

function buttonByText(
  root: ParentNode | null | undefined,
  label: string,
): HTMLButtonElement | null {
  return (
    [...(root?.querySelectorAll('button') ?? [])].find((button) => button.textContent === label) ??
    null
  );
}

function paint(chromeSurface: 'panel' | 'page'): HTMLElement {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, chromeSurface);
  renderer.setBoards(BOARDS, 'ops', {});
  renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), UNUSED_HANDLERS);
  return root;
}

describe('chrome controls use the SDK button language', () => {
  test('Board actions, lifecycle, and settings open use oc-sdk-btn', () => {
    const panel = paint('panel');
    expectSdkSelectTrigger(buttonBySelector(panel, 'button.board-actions-open'));
    panel.querySelector<HTMLButtonElement>('button.board-actions-open')?.click();
    const panelMenu = panel.querySelector('.board-actions-dropdown');
    expectSdkButton(panelMenu?.querySelector('button.board-create') ?? null);
    expectSdkButton(panelMenu?.querySelector('button.board-rename') ?? null);
    expectSdkButton(panelMenu?.querySelector('button.board-archive') ?? null);
    expectSdkButton(panelMenu?.querySelector('button.board-restore-open') ?? null);
    expectSdkButton(buttonByText(panelMenu, 'Board settings'));

    const page = paint('page');
    expectSdkSelectTrigger(buttonBySelector(page, 'button.board-actions-open'));
    const lifecycle = page.querySelector('.board-header-lifecycle');
    expect(lifecycle?.querySelector(':scope > button.board-create')).toBeNull();
    expect(lifecycle?.querySelector(':scope > button.board-rename')).toBeNull();
    expect(lifecycle?.querySelector(':scope > button.board-archive')).toBeNull();
    page.querySelector<HTMLButtonElement>('button.board-actions-open')?.click();
    const pageMenu = page.querySelector('.board-actions-dropdown');
    expectSdkButton(pageMenu?.querySelector('button.board-create') ?? null);
    expectSdkButton(pageMenu?.querySelector('button.board-rename') ?? null);
    expectSdkButton(pageMenu?.querySelector('button.board-archive') ?? null);
    expectSdkButton(pageMenu?.querySelector('button.board-restore-open') ?? null);
    expectSdkButton(pageMenu?.querySelector('button.board-settings-open') ?? null);
  });

  test('Select cards and the swarm toggle use oc-sdk-btn', () => {
    const root = paint('page');
    expectSdkButton(buttonBySelector(root, 'button.board-select-cards'));
    expectSdkButton(buttonBySelector(root, 'button.swarm-template-toggle'));
  });
});

describe('destructive chrome confirm focus', () => {
  test('opens with focus on Cancel rather than Delete', () => {
    const root = rootWithId();
    void openChromeConfirm(root, {
      title: 'Delete cards',
      body: 'Deletion cannot be undone.',
      names: ['Alpha'],
      confirmLabel: 'Delete',
      destructive: true,
    });
    const dialog = root.querySelector('dialog.board-confirm-dialog');
    const focused = document.activeElement;
    const focusedLabel =
      focused instanceof HTMLButtonElement ? focused.textContent : focused?.nodeName;
    expect(focusedLabel).toBe('Cancel');
    expect(buttonByText(dialog, 'Delete')).not.toBeNull();
  });
});

describe('quiet secondary actions', () => {
  test('Edit stays primary while Unblock, Unassign, and dependency Remove stay quiet', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(
      boardOf(
        seedCard('parent', 'done', 'Parent'),
        seedCard('child', 'blocked', 'Child', undefined, 'proj-1', ['parent']),
      ),
      UNUSED_HANDLERS,
    );
    cardNode(root, 'child').click();
    const actions = root.querySelector('.card-detail-actions');
    const edit = buttonByText(actions, 'Edit');
    const unblock = buttonByText(actions, 'Unblock');
    expect(edit?.dataset.variant).toBe('default');
    expect(QUIET_VARIANTS.has(unblock?.dataset.variant ?? '')).toBe(true);
    const unassign = buttonByText(root.querySelector('section.card-assignee'), 'Unassign');
    expect(QUIET_VARIANTS.has(unassign?.dataset.variant ?? '')).toBe(true);
    const remove = buttonBySelector(root, '.card-dependency-item button');
    expect(remove?.textContent).toBe('Remove');
    expect(QUIET_VARIANTS.has(remove?.dataset.variant ?? '')).toBe(true);
  });
});

describe('hotspot file card confirm', () => {
  test('uses a chrome confirm dialog and does not call window.confirm', async () => {
    const confirms: string[] = [];
    const descriptor = Object.getOwnPropertyDescriptor(window, 'confirm');
    Object.defineProperty(window, 'confirm', {
      configurable: true,
      writable: true,
      value: (message?: string) => {
        confirms.push(String(message ?? ''));
        return true;
      },
    });
    try {
      const root = rootWithId();
      const calls: string[] = [];
      const board = boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'A', [
          {
            author: 'Ann',
            authorKind: 'human',
            text: 'hotspot:src/shared.ts',
            createdAtIso: '2026-12-05T12:00:00.000Z',
          },
        ]),
        seedCard('b', 'todo', 'B', [
          {
            author: 'Ann',
            authorKind: 'human',
            text: 'hotspot:src/shared.ts',
            createdAtIso: '2026-12-05T12:00:00.000Z',
          },
        ]),
      );
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.renderBoard(board, {
        ...UNUSED_HANDLERS,
        onEnsureHotspotFileCard: (path) => {
          calls.push(path);
          return Promise.resolve({ board, cardId: 'a' });
        },
      });
      cardNode(root, 'a').click();
      await settle();
      root.querySelector<HTMLButtonElement>('[data-testid="hotspot-file-action"]')?.click();
      await settle();
      expect(confirms).toEqual([]);
      const dialog = root.querySelector('dialog.board-confirm-dialog');
      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain('src/shared.ts');
      buttonByText(dialog, 'Cancel')?.click();
      await settle();
      expect(calls).toEqual([]);

      root.querySelector<HTMLButtonElement>('[data-testid="hotspot-file-action"]')?.click();
      await settle();
      const again = root.querySelector('dialog.board-confirm-dialog');
      buttonByText(again, 'Create card for file')?.click();
      await settle();
      expect(calls).toEqual(['src/shared.ts']);
    } finally {
      if (descriptor === undefined) {
        Reflect.deleteProperty(window, 'confirm');
      } else {
        Object.defineProperty(window, 'confirm', descriptor);
      }
    }
  });
});
