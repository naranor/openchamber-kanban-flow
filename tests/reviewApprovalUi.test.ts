import { beforeAll, describe, expect, test } from 'bun:test';
import type { BoardState, ColumnId } from '../src/domain/index.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, type Deferred, deferred, seedCard } from './support/host.ts';
import { cardNode, columnNode, dragEvent, dragStub, panelButton } from './support/panel.ts';

beforeAll(installDom);

const SEND_TARGETS = [
  { label: 'Send to Triage', columnId: 'triage' },
  { label: 'Send to To Do', columnId: 'todo' },
  { label: 'Send to Ready', columnId: 'ready' },
] as const;

interface ApproveCall {
  readonly cardId: string;
  readonly summary: string | undefined;
}

interface RejectCall {
  readonly cardId: string;
  readonly columnId: 'triage' | 'todo' | 'ready';
  readonly reason: string;
}

interface Harness {
  readonly root: HTMLElement;
  readonly moves: Array<{ cardId: string; columnId: ColumnId }>;
  readonly approves: ApproveCall[];
  readonly rejects: RejectCall[];
  readonly approveGates: Array<Deferred<BoardState>>;
  readonly rejectGates: Array<Deferred<BoardState>>;
}

function setup(...tasks: Parameters<typeof boardOf>): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const moves: Harness['moves'] = [];
  const approves: ApproveCall[] = [];
  const rejects: RejectCall[] = [];
  const approveGates: Array<Deferred<BoardState>> = [];
  const rejectGates: Array<Deferred<BoardState>> = [];
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onMoveCard: (cardId, columnId) => {
      moves.push({ cardId, columnId });
      return Promise.reject(new Error('raw move'));
    },
    onApproveReview: (cardId, summary) => {
      approves.push({ cardId, summary });
      const gate = deferred<BoardState>();
      approveGates.push(gate);
      return gate.promise;
    },
    onRejectReview: (cardId, columnId, reason) => {
      rejects.push({ cardId, columnId, reason });
      const gate = deferred<BoardState>();
      rejectGates.push(gate);
      return gate.promise;
    },
  };
  renderer.renderBoard(boardOf(...tasks), handlers);
  return { root, moves, approves, rejects, approveGates, rejectGates };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const found = gates[index];
  if (found === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return found;
}

function openCard(root: HTMLElement, cardId: string): void {
  cardNode(root, cardId).click();
}

function reviewRowLabels(root: HTMLElement): string[] {
  return [...root.querySelectorAll('section.card-review .card-review-row button')].map(
    (node) => node.textContent ?? '',
  );
}

function reviewPromptTitle(root: HTMLElement): string {
  return root.querySelector('.card-review-prompt-title')?.textContent ?? '';
}

function setReviewText(root: HTMLElement, value: string): void {
  const field = root.querySelector<HTMLTextAreaElement>('textarea.card-review-prompt-text');
  if (field === null) {
    throw new Error('review text missing');
  }
  field.value = value;
  field.dispatchEvent(inputEvent());
}

function confirmReview(root: HTMLElement): void {
  const dialog = root.querySelector('dialog.card-gate-dialog');
  const found = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.dataset.variant === 'default',
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error('review confirm missing');
  }
  found.click();
}

function dropCard(root: HTMLElement, cardId: string, columnId: ColumnId): void {
  const stub = dragStub();
  cardNode(root, cardId).dispatchEvent(dragEvent('dragstart', stub));
  columnNode(root, columnId).dispatchEvent(dragEvent('drop', stub));
}

function cardIds(root: HTMLElement, columnId: ColumnId): Array<string | null> {
  return [...root.querySelectorAll(`section[data-column-id="${columnId}"] div.board-card`)].map(
    (node) => node.getAttribute('data-card-id'),
  );
}

describe('review card controls', () => {
  test('a review card shows Approve and the send-back controls', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    openCard(h.root, 'a');
    expect(reviewRowLabels(h.root)).toEqual([
      'Approve',
      'Send to Triage',
      'Send to To Do',
      'Send to Ready',
    ]);
    expect(h.root.querySelector('.card-review-return-reason')).toBeNull();
    expect(h.root.querySelector('section.card-detail')?.textContent ?? '').not.toContain(
      'Request changes',
    );
  });

  test('Send to Ready is hidden when a direct child is not done', () => {
    const h = setup(
      seedCard('parent', 'review', 'Parent'),
      seedCard('child', 'todo', 'Child', undefined, undefined, ['parent']),
    );
    openCard(h.root, 'parent');
    const labels = reviewRowLabels(h.root);
    expect(labels).toContain('Send to To Do');
    expect(labels).not.toContain('Send to Ready');
  });

  test('work report and review summary render verbatim', () => {
    const h = setup({
      ...seedCard('a', 'review', 'Alpha'),
      workReport: '  built it  ',
      reviewSummary: '  ok  ',
    });
    openCard(h.root, 'a');
    expect(h.root.querySelector('.card-review-work-report')?.textContent).toBe('  built it  ');
    expect(h.root.querySelector('.card-review-summary')?.textContent).toBe('  ok  ');
  });
});

describe('review approve prompt', () => {
  test('an empty approval note calls onApproveReview without a summary', async () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Approve').click();
    expect(reviewPromptTitle(h.root)).toContain('Approve');
    const label = h.root.querySelector('textarea.card-review-prompt-text')?.closest('label');
    expect(label?.textContent ?? '').toContain('Approval note');
    expect(label?.textContent ?? '').toContain('optional');
    confirmReview(h.root);
    expect(h.approves).toEqual([{ cardId: 'a', summary: undefined }]);
    expect(h.moves).toEqual([]);
    gateAt(h.approveGates, 0).resolve(boardOf(seedCard('a', 'done', 'Alpha')));
    await settle();
    expect(cardIds(h.root, 'done')).toEqual(['a']);
  });

  test('a whitespace approval note calls onApproveReview without a summary', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Approve').click();
    setReviewText(h.root, '   ');
    confirmReview(h.root);
    expect(h.approves).toEqual([{ cardId: 'a', summary: undefined }]);
  });

  test('a typed approval note is passed verbatim', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Approve').click();
    setReviewText(h.root, '  ship it  ');
    confirmReview(h.root);
    expect(h.approves).toEqual([{ cardId: 'a', summary: '  ship it  ' }]);
  });
});

describe('review send-back prompts', () => {
  for (const target of SEND_TARGETS) {
    test(`${target.label} with blank text shows Review remarks are required`, () => {
      const h = setup(seedCard('a', 'review', 'Alpha'));
      openCard(h.root, 'a');
      panelButton(h.root, target.label).click();
      expect(reviewPromptTitle(h.root)).toContain(target.label.slice('Send to '.length));
      const label = h.root.querySelector('textarea.card-review-prompt-text')?.closest('label');
      expect(label?.textContent ?? '').toContain('Remarks');
      expect(label?.textContent ?? '').toContain('required');
      confirmReview(h.root);
      const error = h.root.querySelector('.card-review-prompt-error');
      expect(error?.textContent).toBe('Review remarks are required');
      expect(error?.getAttribute('role')).toBe('alert');
      expect(h.rejects).toEqual([]);
      setReviewText(h.root, '   ');
      confirmReview(h.root);
      expect(h.rejects).toEqual([]);
      expect(h.root.querySelector('.card-review-prompt-error')?.textContent).toBe(
        'Review remarks are required',
      );
    });

    test(`${target.label} with text calls onRejectReview for that column`, () => {
      const h = setup(seedCard('a', 'review', 'Alpha'));
      openCard(h.root, 'a');
      panelButton(h.root, target.label).click();
      setReviewText(h.root, 'needs tests');
      confirmReview(h.root);
      expect(h.rejects).toEqual([
        { cardId: 'a', columnId: target.columnId, reason: 'needs tests' },
      ]);
      expect(h.moves).toEqual([]);
    });
  }
});

describe('review move interception', () => {
  test('dragging a review card onto Done opens the approve prompt', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    dropCard(h.root, 'a', 'done');
    expect(h.moves).toEqual([]);
    expect(h.root.querySelector('.card-complete-prompt')).toBeNull();
    expect(reviewPromptTitle(h.root)).toContain('Approve');
  });

  test('dragging a review card onto To Do opens the To Do prompt', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    dropCard(h.root, 'a', 'todo');
    expect(h.moves).toEqual([]);
    expect(reviewPromptTitle(h.root)).toContain('To Do');
  });

  test('Move to Triage from review opens the Triage prompt', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Move to Triage').click();
    expect(h.moves).toEqual([]);
    expect(reviewPromptTitle(h.root)).toContain('Triage');
  });
});

describe('request review label', () => {
  test('request review labels the textarea Work report required', () => {
    const h = setup(seedCard('a', 'running', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Request review').click();
    const label = h.root.querySelector('textarea.card-review-prompt-text')?.closest('label');
    expect(label?.textContent ?? '').toContain('Work report');
    expect(label?.textContent ?? '').toContain('required');
  });
});
