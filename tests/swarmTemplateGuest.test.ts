import { describe, expect, spyOn, test } from 'bun:test';
import { BOARD_COLUMNS } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { emptySwarmDraft, mountSwarmTemplateControl } from '../src/ui/swarmTemplateForm.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf } from './support/host.ts';

installDom();

function setSwarmField(root: HTMLElement, label: string, value: string): void {
  const field = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[aria-label="${label}"]`,
  );
  if (field === null) {
    throw new Error(`swarm field missing: ${label}`);
  }
  field.value = value;
  field.dispatchEvent(inputEvent());
}

describe('swarm template guest UI', () => {
  test('exposes testid and label with default one worker', async () => {
    const root = rootWithId();
    mountSwarmTemplateControl(root, async () => undefined, {
      draft: emptySwarmDraft(),
      step: 0,
      error: '',
      busy: false,
    });
    const section = root.querySelector('[data-testid="swarm-template"]');
    expect(section).not.toBeNull();
    expect(section?.querySelector('.swarm-template-toggle')?.textContent).toBe('Swarm template');
    const toggle = section?.querySelector('.swarm-template-toggle') as HTMLButtonElement;
    toggle.click();
    await settle();
    expect(root.querySelector('.swarm-template-step-root')?.hasAttribute('hidden')).toBe(false);
    expect(root.querySelector('.swarm-template-step-workers')?.hasAttribute('hidden')).toBe(true);
    expect(root.querySelector('.swarm-template-submit')?.hasAttribute('hidden')).toBe(true);
    setSwarmField(root, 'Root title', 'Keep me');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    expect(root.querySelectorAll('.swarm-template-worker')).toHaveLength(1);
    expect(root.querySelector('.swarm-template-step-workers')?.hasAttribute('hidden')).toBe(false);
    setSwarmField(root, 'Worker 1 title', 'Worker');
    setSwarmField(root, 'Worker 1 project', 'Ops');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    const submit = root.querySelector<HTMLButtonElement>('.swarm-template-submit');
    expect(submit?.hasAttribute('hidden')).toBe(false);
    expect(submit?.textContent).toBe('Apply swarm template');
    expect(submit?.dataset.variant).toBe('default');
    expect(root.querySelector<HTMLButtonElement>('.swarm-template-cancel')?.dataset.variant).toBe(
      'ghost',
    );
    const title = root.querySelector<HTMLInputElement>('[aria-label="Root title"]');
    if (title === null) {
      throw new Error('root title missing');
    }
    title.value = 'Keep me';
    title.dispatchEvent(inputEvent());
    root.querySelector<HTMLButtonElement>('.swarm-template-back')?.click();
    expect(root.querySelector<HTMLInputElement>('[aria-label="Root title"]')?.value).toBe(
      'Keep me',
    );
  });

  test('next and back focus the first control of the visible step', async () => {
    const root = rootWithId();
    let applied = 0;
    mountSwarmTemplateControl(
      root,
      async () => {
        applied += 1;
      },
      { draft: emptySwarmDraft(), step: 0, error: '', busy: false },
    );
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    try {
      root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
      await settle();
      setSwarmField(root, 'Root title', 'Root');
      root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
      const workers = root.querySelector('.swarm-template-step-workers');
      expect(workers?.hasAttribute('hidden')).toBe(false);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Worker 1 title');
      expect(workers?.contains(document.activeElement)).toBe(true);

      root.querySelector<HTMLButtonElement>('.swarm-template-back')?.click();
      const rootStep = root.querySelector('.swarm-template-step-root');
      expect(rootStep?.hasAttribute('hidden')).toBe(false);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Root title');
      expect(rootStep?.contains(document.activeElement)).toBe(true);
      expect(scroll).not.toHaveBeenCalled();

      root.querySelector<HTMLButtonElement>('.swarm-template-cancel')?.click();
      expect(root.querySelector('dialog.swarm-template-dialog')?.hasAttribute('open')).toBe(false);
      expect(applied).toBe(0);
    } finally {
      scroll.mockRestore();
    }
  });

  test('step indicator shows 1 of 3 and follows Next and Back', async () => {
    const root = rootWithId();
    mountSwarmTemplateControl(root, async () => undefined, {
      draft: emptySwarmDraft(),
      step: 0,
      error: '',
      busy: false,
    });
    root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
    await settle();
    const progress = (): string =>
      root.querySelector('.swarm-template-progress')?.textContent ?? '';
    expect(progress()).toContain('1');
    expect(progress()).toContain('3');
    setSwarmField(root, 'Root title', 'Root');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    expect(progress()).toContain('2');
    expect(progress()).toContain('3');
    root.querySelector<HTMLButtonElement>('.swarm-template-back')?.click();
    expect(progress()).toContain('1');
    expect(progress()).toContain('3');
  });

  test('empty root title blocks Next', async () => {
    const root = rootWithId();
    mountSwarmTemplateControl(root, async () => undefined, {
      draft: emptySwarmDraft(),
      step: 0,
      error: '',
      busy: false,
    });
    root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
    await settle();
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    expect(root.querySelector('.swarm-template-step-root')?.hasAttribute('hidden')).toBe(false);
    expect(root.querySelector('.swarm-template-step-workers')?.hasAttribute('hidden')).toBe(true);
    expect(root.querySelector('.swarm-template-error')?.textContent).not.toBe('');
  });

  test('empty worker blocks Next and verify shows the role note', async () => {
    const root = rootWithId();
    let applied = 0;
    mountSwarmTemplateControl(
      root,
      async () => {
        applied += 1;
      },
      { draft: emptySwarmDraft(), step: 0, error: '', busy: false },
    );
    root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
    await settle();
    setSwarmField(root, 'Root title', 'Root');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    expect(root.querySelector('.swarm-template-step-workers')?.hasAttribute('hidden')).toBe(false);
    expect(root.querySelector('.swarm-template-error')?.textContent).not.toBe('');

    setSwarmField(root, 'Worker 1 title', 'Worker');
    setSwarmField(root, 'Worker 1 project', 'Ops');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    const note = root.querySelector('.swarm-template-role-note')?.textContent ?? '';
    expect(root.querySelector('.swarm-template-step-verify')?.hasAttribute('hidden')).toBe(false);
    expect(note.toLowerCase()).toContain('verifier');
    expect(note.toLowerCase()).toContain('assembler');
    root.querySelector<HTMLButtonElement>('.swarm-template-submit')?.click();
    await settle();
    expect(applied).toBe(0);
    expect(root.querySelector('.swarm-template-step-verify')?.hasAttribute('hidden')).toBe(false);
    expect(root.querySelector('.swarm-template-error')?.textContent).not.toBe('');
  });

  test('BOARD_COLUMNS inventory unchanged', () => {
    expect(BOARD_COLUMNS).toHaveLength(8);
  });

  test('swarm draft survives an unrelated paint and the dialog is named', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {});
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
    await settle();
    const dialog = root.querySelector('dialog.swarm-template-dialog');
    const heading = dialog?.querySelector('h2');
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
    const title = dialog?.querySelector<HTMLInputElement>('[aria-label="Root title"]');
    if (title === undefined || title === null || dialog === null) {
      throw new Error('swarm title missing');
    }
    title.value = 'Keep me';
    title.dispatchEvent(inputEvent());
    renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
    await settle();
    const again = root.querySelector('dialog.swarm-template-dialog');
    expect(again).toBe(dialog);
    expect(again?.querySelector<HTMLInputElement>('[aria-label="Root title"]')?.value).toBe(
      'Keep me',
    );
  });

  test('rejected swarm apply exposes an alert', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setBoards([{ slug: 'ops', name: 'Ops', description: '', archived: false }], 'ops', {});
    renderer.renderBoard(boardOf(), {
      ...UNUSED_HANDLERS,
      onApplySwarmTemplate: () => Promise.reject(new Error('swarm boom')),
    });
    root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
    await settle();
    setSwarmField(root, 'Root title', 'Root');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    setSwarmField(root, 'Worker 1 title', 'Worker');
    setSwarmField(root, 'Worker 1 project', 'Ops');
    root.querySelector<HTMLButtonElement>('.swarm-template-next')?.click();
    setSwarmField(root, 'Verifier title', 'Verifier');
    setSwarmField(root, 'Verifier project', 'Ops');
    setSwarmField(root, 'Assembler title', 'Assembler');
    setSwarmField(root, 'Assembler project', 'Ops');
    root.querySelector<HTMLButtonElement>('.swarm-template-submit')?.click();
    await settle();
    const error = root.querySelector('.swarm-template-error');
    expect(error?.textContent).toBe('swarm boom');
    expect(error?.getAttribute('role')).toBe('alert');
  });
});
