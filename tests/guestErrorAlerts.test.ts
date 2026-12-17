import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CardComment, TaskCard } from '../src/domain/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, boardWithLabel, fakeHost, seedCard } from './support/host.ts';
import {
  assigneeButton,
  assigneeTrigger,
  cardNode,
  declarationsOf,
  panelButton,
  panelField,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const NOW = '2026-12-13T12:00:00.000Z';
const PROJECT = { id: 'p1', name: 'App', directory: '/app' };

const ERROR_SELECTORS = [
  '.card-schedule-error',
  '.card-assignee-error',
  '.card-assignee-host-error',
  '.card-session-error',
  '.card-triage-error',
  '.card-dependencies-error',
  '.card-hotspot-actions-error',
  '.card-attachments-error',
  '.card-detail-error',
  '.card-move-error',
  '.board-lifecycle-error',
] as const;

function comment(text: string): CardComment {
  return { author: 'Ann', authorKind: 'human', text, createdAtIso: NOW };
}

function alertNode(root: HTMLElement, selector: string): HTMLElement {
  const node = root.querySelector<HTMLElement>(selector);
  if (node === null) {
    throw new Error(`missing ${selector}`);
  }
  expect(node.getAttribute('role')).toBe('alert');
  return node;
}

function fileName(input: HTMLInputElement): string {
  const aria = input.getAttribute('aria-label')?.trim() ?? '';
  if (aria !== '') {
    return aria;
  }
  const labelledBy = input.getAttribute('aria-labelledby');
  if (labelledBy !== null && labelledBy !== '') {
    const text = input.ownerDocument.getElementById(labelledBy)?.textContent?.trim() ?? '';
    if (text !== '') {
      return text;
    }
  }
  const parent = input.parentElement;
  if (parent?.tagName === 'LABEL') {
    const copy = parent.cloneNode(true) as HTMLElement;
    copy.querySelector('input')?.remove();
    return (copy.textContent ?? '').trim();
  }
  return '';
}

function confirmButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('dialog.board-confirm-dialog button')].find(
    (node) => node.textContent === label,
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`confirm missing: ${label}`);
  }
  return found;
}

describe('guest error alerts', () => {
  test('schedule, assignee, session, and host errors are alerts tied to their fields', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setProjects({ status: 'ready', projects: [PROJECT] });
    renderer.renderBoard(boardOf(seedCard('a', 'ready', 'Alpha', undefined, 'p1')), {
      ...UNUSED_HANDLERS,
      onSetCardSchedule: () => Promise.reject(new Error('schedule failed')),
      onClearCardAssignee: () => Promise.reject(new Error('Project id is required')),
      onStartCardSession: () => Promise.reject(new Error('session failed')),
    });
    cardNode(root, 'a').click();

    const schedule = root.querySelector<HTMLInputElement>('.card-schedule-input');
    if (schedule === null) {
      throw new Error('schedule input missing');
    }
    schedule.value = '2026-06-01T12:00';
    schedule.dispatchEvent(inputEvent());
    panelButton(root, 'Save schedule').click();
    await settle();
    const scheduleAlert = alertNode(root, '.card-schedule-error');
    const scheduleAfter = root.querySelector<HTMLInputElement>('.card-schedule-input');
    expect(scheduleAfter?.getAttribute('aria-invalid')).toBe('true');
    expect(scheduleAfter?.getAttribute('aria-describedby')).toBe(scheduleAlert.id);

    assigneeButton(root, 'Unassign').click();
    await settle();
    const assigneeAlert = alertNode(root, '.card-assignee-error');
    expect(assigneeTrigger(root).getAttribute('aria-invalid')).toBe('true');
    expect(assigneeTrigger(root).getAttribute('aria-describedby')).toBe(assigneeAlert.id);

    root.querySelector<HTMLButtonElement>('section.card-session button')?.click();
    await settle();
    alertNode(root, '.card-session-error');

    renderer.setProjects({ status: 'error', projects: [], message: 'projects down' });
    alertNode(root, '.card-assignee-host-error');
  });

  test('triage, dependency, hotspot, attachment, detail, and move errors are alerts', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const parent = seedCard('p', 'todo', 'Parent');
    const child = seedCard('c', 'todo', 'Child', undefined, undefined, ['p']);
    const hot = boardWithLabel(
      'Ann',
      seedCard('a', 'triage', 'Alpha', [comment('hotspot:src/shared.ts')]),
      seedCard('b', 'todo', 'Beta', [comment('hotspot:src/shared.ts')]),
      parent,
      child,
    );
    const alpha = hot.tasks[0];
    if (alpha === undefined) {
      throw new Error('alpha card missing');
    }
    const withFile: TaskCard = {
      ...alpha,
      attachments: [
        {
          id: 'att-1',
          name: 'note.txt',
          relativePath: 'attachments/att-1',
          byteLength: 4,
        },
      ],
    };
    renderer.renderBoard(
      { ...hot, tasks: [withFile, ...hot.tasks.slice(1)] },
      {
        ...UNUSED_HANDLERS,
        onTriageSpecify: () => Promise.reject(new Error('triage failed')),
        onUnlinkCardParent: () => Promise.reject(new Error('unlink failed')),
        onEnsureHotspotFileCard: () => Promise.reject(new Error('hotspot failed')),
        onDownloadCardAttachment: () => Promise.reject(new Error('download failed')),
        onAttachCardFile: () => Promise.reject(new Error('unused')),
        onUpdateCard: (_cardId, input) =>
          Promise.reject(
            new Error(
              input.title.trim() === '' ? 'Card title is required' : 'Priority must be an integer',
            ),
          ),
        onMoveCard: () => Promise.reject(new Error('move failed')),
      },
    );
    cardNode(root, 'a').click();
    panelButton(root, 'Specify').click();
    await settle();
    alertNode(root, '.card-triage-error');

    root.querySelector<HTMLButtonElement>('[data-testid="hotspot-file-action"]')?.click();
    await settle();
    confirmButton(root, 'Create card for file').click();
    await settle();
    alertNode(root, '.card-hotspot-actions-error');

    const file = root.querySelector<HTMLInputElement>(
      'section.card-attachments input[type="file"]',
    );
    if (file === null) {
      throw new Error('file input missing');
    }
    expect(fileName(file)).not.toBe('');
    const download = [...root.querySelectorAll('section.card-attachments button')].find(
      (node) => node.textContent === 'Download',
    );
    if (!(download instanceof HTMLButtonElement)) {
      throw new Error('download missing');
    }
    download.click();
    await settle();
    const attachmentAlert = alertNode(root, '.card-attachments-error');
    const fileAfter = root.querySelector<HTMLInputElement>(
      'section.card-attachments input[type="file"]',
    );
    expect(fileAfter?.getAttribute('aria-invalid')).toBe('true');
    expect(fileAfter?.getAttribute('aria-describedby')).toBe(attachmentAlert.id);

    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Title'), '  ');
    panelButton(root, 'Save').click();
    await settle();
    const titleAlert = alertNode(root, '.card-detail-error');
    expect(panelField(root, 'Title').getAttribute('aria-invalid')).toBe('true');
    expect(panelField(root, 'Title').getAttribute('aria-describedby')).toBe(titleAlert.id);

    setField(panelField(root, 'Title'), 'Ok');
    setField(panelField(root, 'Priority'), 'abc');
    panelButton(root, 'Save').click();
    await settle();
    const priorityAlert = alertNode(root, '.card-detail-error');
    expect(panelField(root, 'Priority').getAttribute('aria-invalid')).toBe('true');
    expect(panelField(root, 'Priority').getAttribute('aria-describedby')).toBe(priorityAlert.id);

    panelButton(root, 'Cancel').click();
    cardNode(root, 'c').click();
    panelButton(root, 'Move to Ready').click();
    await settle();
    alertNode(root, '.card-move-error');

    root.querySelector<HTMLButtonElement>('[aria-label="Remove parent Parent"]')?.click();
    await settle();
    alertNode(root, '.card-dependencies-error');
  });

  test('error text uses the host error-text token', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    for (const selector of ERROR_SELECTORS) {
      expect(declarationsOf(css, selector)).toMatch(/color:\s*var\(--oc-error-text\)/);
    }
  });
});

describe('board loading before first paint', () => {
  test('root shows a loading status until the first board paint', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'panel');
    const pending = createBoardReady(renderer, { surface: 'panel' })(fakeHost().host);
    const loading = root.querySelector<HTMLElement>('.board-loading');
    expect(loading?.getAttribute('role')).toBe('status');
    expect(loading?.textContent).toBe('Loading board');
    expect(root.querySelector('.board-columns')).toBeNull();
    await pending;
    expect(root.querySelector('.board-columns')).not.toBeNull();
    expect(root.querySelector('.board-loading')).toBeNull();
  });

  test('panel and page paint loading before the host is ready', () => {
    const panel = readFileSync('src/panel.ts', 'utf8');
    const page = readFileSync('src/page.ts', 'utf8');
    const ready = readFileSync('src/ui/boardReady.ts', 'utf8');
    expect(panel).toContain('showBoardLoading()');
    expect(page).toContain('showBoardLoading()');
    expect(ready).toContain('showBoardLoading()');
  });
});
