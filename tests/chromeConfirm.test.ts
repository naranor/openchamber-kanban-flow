import { beforeAll, describe, expect, test } from 'bun:test';
import { openChromeConfirm } from '../src/ui/chromeConfirm.ts';
import { installDom, rootWithId } from './support/dom.ts';

beforeAll(installDom);

describe('openChromeConfirm', () => {
  test('names the dialog, lists names, and resolves false on Cancel', async () => {
    const root = rootWithId();
    const pending = openChromeConfirm(root, {
      title: 'Delete cards',
      body: 'Deletion cannot be undone.',
      names: ['Alpha', 'Beta'],
      confirmLabel: 'Delete',
      destructive: true,
    });
    const dialog = root.querySelector('dialog.board-chrome-dialog');
    const heading = dialog?.querySelector('h2');
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
    expect(heading?.textContent).toBe('Delete cards');
    expect(dialog?.textContent).toContain('Deletion cannot be undone.');
    expect(
      [...(dialog?.querySelectorAll('.board-confirm-names li') ?? [])].map(
        (node) => node.textContent,
      ),
    ).toEqual(['Alpha', 'Beta']);
    const confirm = [...(dialog?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Delete',
    );
    expect(confirm?.dataset.variant).toBe('destructive');
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Cancel')
      ?.click();
    expect(await pending).toBe(false);
    expect(root.querySelector('dialog.board-chrome-dialog')).toBeNull();
  });

  test('resolves true only from the primary button', async () => {
    const root = rootWithId();
    const pending = openChromeConfirm(root, {
      title: 'Archive board',
      body: 'This board can be restored later.',
      names: [],
      confirmLabel: 'Archive',
      destructive: false,
    });
    const dialog = root.querySelector('dialog');
    expect(dialog?.querySelector('.board-confirm-names')).toBeNull();
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Archive')
      ?.click();
    expect(await pending).toBe(true);
  });
});
