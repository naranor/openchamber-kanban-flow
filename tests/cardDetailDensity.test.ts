import { beforeAll, describe, expect, test } from 'bun:test';
import type { TaskCard } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { formatDisplayTime } from '../src/ui/formatTime.ts';
import { installDom, rootWithId, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, boardWithLabel, seedCard } from './support/host.ts';
import { cardNode, keydown, panel, panelButton, panelField, setField } from './support/panel.ts';

beforeAll(installDom);

function setup(board: ReturnType<typeof boardOf>) {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  renderer.renderBoard(board, UNUSED_HANDLERS);
  return { root, renderer, board };
}

function asDetails(node: Element | null | undefined): (HTMLElement & { open: boolean }) | null {
  if (node === null || node === undefined || node.tagName !== 'DETAILS') {
    return null;
  }
  return node as HTMLElement & { open: boolean };
}

function disclosureOf(section: Element | null): (HTMLElement & { open: boolean }) | null {
  return asDetails(section?.querySelector(':scope > details'));
}

function agentSettings(root: HTMLElement): (HTMLElement & { open: boolean }) | null {
  return asDetails(root.querySelector('details.card-agent-settings'));
}

describe('agent settings start collapsed', () => {
  test('view mode does not force Agent settings open', () => {
    const board = boardOf(seedCard('a', 'todo', 'Alpha', undefined, undefined, undefined));
    const card = board.tasks[0];
    if (card === undefined) {
      throw new Error('card missing');
    }
    const withTenant: TaskCard = { ...card, tenant: 'acme' };
    const { root, renderer } = setup(boardOf(withTenant));

    cardNode(root, 'a').click();
    const closed = agentSettings(root);
    expect(closed).not.toBeNull();
    expect(closed?.open).toBe(false);

    closed?.querySelector('summary')?.click();
    expect(agentSettings(root)?.open).toBe(true);

    renderer.renderBoard(boardOf(withTenant), UNUSED_HANDLERS);
    expect(agentSettings(root)?.open).toBe(true);
  });

  test('edit mode keeps Agent settings closed for empty and filled drafts', () => {
    const plain = seedCard('a', 'todo', 'Alpha');
    const filled: TaskCard = { ...seedCard('b', 'todo', 'Beta'), tenant: 'acme', model: 'opus' };
    const { root } = setup(boardOf(plain, filled));

    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    expect(agentSettings(root)?.open).toBe(false);

    panelButton(root, 'Cancel').click();
    cardNode(root, 'b').click();
    panelButton(root, 'Edit').click();
    expect(agentSettings(root)?.open).toBe(false);
  });
});

describe('secondary sections start collapsed in view mode', () => {
  test('Schedule, Dependencies, Attachments, and Events are closed until expanded', () => {
    const parent = seedCard('p', 'todo', 'Parent');
    const child = seedCard('c', 'done', 'Child', undefined, undefined, ['p']);
    const { root, renderer, board } = setup(boardOf(parent, child));

    cardNode(root, 'p').click();
    const detail = panel(root);
    expect(detail?.querySelector('.card-detail-title')?.closest('details')).toBeNull();
    expect(detail?.querySelector('.card-detail-actions')?.closest('details')).toBeNull();

    const schedule = disclosureOf(root.querySelector('section.card-schedule'));
    const dependencies = disclosureOf(root.querySelector('section.card-dependencies'));
    const attachments = disclosureOf(root.querySelector('section.card-attachments'));
    const events = disclosureOf(root.querySelector('section.card-events'));
    expect(schedule?.open).toBe(false);
    expect(dependencies?.open).toBe(false);
    expect(attachments?.open).toBe(false);
    expect(events?.open).toBe(false);
    expect(schedule?.querySelector('input.card-schedule-input')).not.toBeNull();
    expect(dependencies?.querySelector('.card-dependencies-parents')).not.toBeNull();
    expect(attachments?.querySelector('.card-attachments-title')).not.toBeNull();
    expect(events?.querySelector('.card-event-list')).not.toBeNull();
    expect(root.querySelector('section.card-schedule')?.textContent).toContain('Schedule');
    expect(root.querySelector('section.card-dependencies')?.className).toBe('card-dependencies');
    expect(root.querySelector('section.card-attachments')?.className).toBe('card-attachments');
    expect(root.querySelector('section.card-events')?.className).toBe('card-events');

    schedule?.querySelector('summary')?.click();
    expect(disclosureOf(root.querySelector('section.card-schedule'))?.open).toBe(true);
    renderer.renderBoard(board, UNUSED_HANDLERS);
    expect(disclosureOf(root.querySelector('section.card-schedule'))?.open).toBe(true);
    expect(disclosureOf(root.querySelector('section.card-events'))?.open).toBe(false);
  });
});

describe('edit density copy and Escape', () => {
  test('Unblock is quieter than Edit', () => {
    const blocked: TaskCard = {
      ...seedCard('a', 'blocked', 'Stuck'),
      blockType: 'needs_input',
      blockReason: 'Need a decision',
    };
    const { root } = setup(boardOf(blocked));
    cardNode(root, 'a').click();

    expect(panelButton(root, 'Edit').dataset.variant).toBe('default');
    const unblock = panelButton(root, 'Unblock').dataset.variant;
    expect(unblock === 'secondary' || unblock === 'outline' || unblock === 'ghost').toBe(true);
  });

  test('priority helper says empty means none and a set value is a positive integer', () => {
    const { root } = setup(boardOf(seedCard('a', 'todo', 'Alpha')));
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();

    const field = panelField(root, 'Priority');
    const note = field.parentElement?.querySelector('.oc-sdk-field-note');
    expect(note?.textContent ?? '').toMatch(/empty/i);
    expect(note?.textContent ?? '').toMatch(/none/i);
    expect(note?.textContent ?? '').toMatch(/positive integer/i);
    expect(note?.textContent ?? '').not.toMatch(/\b(low|medium|high)\b/i);
  });

  test('Escape cancels edit and drops the unsaved title', () => {
    const { root } = setup(boardOf(seedCard('a', 'todo', 'Old title')));
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Title'), 'Dirty title');

    keydown(panelField(root, 'Title'), 'Escape');

    expect(panel(root)?.querySelector('.card-detail-title')?.textContent).toBe('Old title');
    expect(panel(root)?.textContent).not.toContain('Dirty title');
    expect(
      [...(panel(root)?.querySelectorAll('div.card-detail-actions button') ?? [])].map(
        (node) => node.textContent,
      ),
    ).toEqual(['Edit', 'Close']);
  });
});

describe('comment Escape and child progress', () => {
  test('Escape blurs a non-empty comment draft without sending it', () => {
    const { root } = setup(boardWithLabel('Ann', seedCard('a', 'todo', 'Alpha')));
    cardNode(root, 'a').click();
    const field = panelField(root, 'Comment');
    setField(field, 'Keep this draft');
    field.focus();

    keydown(field, 'Escape');

    expect(document.activeElement === field).toBe(false);
    expect(panel(root)).not.toBeNull();
    expect(root.querySelector('.card-comment-list')?.textContent).not.toContain('Keep this draft');
    expect(panelField(root, 'Comment').value).toBe('Keep this draft');

    keydown(root, 'Escape');
    expect(panel(root)).not.toBeNull();
  });

  test('Escape blurs a non-empty comment name field', () => {
    const { root } = setup(boardOf(seedCard('a', 'todo', 'Alpha')));
    cardNode(root, 'a').click();
    const field = panelField(root, 'Your name');
    setField(field, 'Ada');
    field.focus();

    keydown(field, 'Escape');

    expect(document.activeElement === field).toBe(false);
    expect(panel(root)).not.toBeNull();
    expect(panelField(root, 'Your name').value).toBe('Ada');
  });

  test('child progress text includes children', () => {
    const parent = seedCard('p', 'todo', 'Parent');
    const children = [
      seedCard('c1', 'done', 'Closed 1', undefined, undefined, ['p']),
      seedCard('c2', 'archived', 'Closed 2', undefined, undefined, ['p']),
      seedCard('c3', 'todo', 'Open 1', undefined, undefined, ['p']),
      seedCard('c4', 'ready', 'Open 2', undefined, undefined, ['p']),
      seedCard('c5', 'todo', 'Open 3', undefined, undefined, ['p']),
    ];
    const { root } = setup(boardOf(parent, ...children));
    const progress = cardNode(root, 'p').querySelector('.board-card-children');
    expect(progress?.textContent).toContain('children');
    expect(progress?.textContent).toContain('2/5');
  });
});

describe('run history and block labels', () => {
  test('run times are formatted and handoff is labeled lines', () => {
    const startedAtIso = '2026-06-01T15:04:00.000Z';
    const endedAtIso = '2026-06-01T16:05:00.000Z';
    const handoff = {
      changedFiles: 'src/a.ts',
      howVerified: 'bun test',
      remainingRisk: 'none',
    };
    const card: TaskCard = {
      ...seedCard('a', 'done', 'Shipped'),
      runAttempts: [
        {
          startedAtIso,
          endedAtIso,
          outcome: 'completed',
          summary: 'Shipped the board',
          handoff,
        },
      ],
    };
    const { root } = setup(boardOf(card));
    cardNode(root, 'a').click();

    const text = root.querySelector('.card-run-item')?.textContent ?? '';
    expect(text).toContain(formatDisplayTime(startedAtIso));
    expect(text).toContain(formatDisplayTime(endedAtIso));
    expect(text).not.toContain(JSON.stringify(handoff, null, 2));
    expect(text).toContain('Changed files: src/a.ts');
    expect(text).toContain('How verified: bun test');
    expect(text).toContain('Remaining risk: none');
  });

  test('needs_input block type reads Needs input', () => {
    const card: TaskCard = {
      ...seedCard('a', 'blocked', 'Stuck'),
      blockType: 'needs_input',
      blockReason: 'Waiting on the owner',
    };
    const { root } = setup(boardOf(card));
    cardNode(root, 'a').click();

    const typeText = root.querySelector('.card-block-type')?.textContent ?? '';
    expect(typeText).toContain('Needs input');
    expect(typeText).not.toContain('needs_input');
  });
});
