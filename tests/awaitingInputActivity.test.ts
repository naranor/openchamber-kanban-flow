import { beforeAll, describe, expect, test } from 'bun:test';
import { hasLiveSession } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, seedCard } from './support/host.ts';
import { cardNode } from './support/panel.ts';

beforeAll(installDom);

const awaiting = {
  ...seedCard('w', 'blocked', 'Waiting', undefined, 'p1', undefined, 'ses-1'),
  blockType: 'needs_input' as const,
  awaitingInput: 'question' as const,
};
const plainBlocked = {
  ...seedCard('b', 'blocked', 'Plain', undefined, 'p1', undefined, 'ses-2'),
  blockType: 'needs_input' as const,
  blockReason: 'r',
  blockRetryCount: 1,
};

describe('hasLiveSession', () => {
  test('running and awaiting-blocked cards are live; plain blocked and others are not', () => {
    expect(hasLiveSession(seedCard('r', 'running'))).toBe(true);
    expect(hasLiveSession(awaiting)).toBe(true);
    expect(hasLiveSession(plainBlocked)).toBe(false);
    expect(hasLiveSession(seedCard('t', 'todo'))).toBe(false);
  });
});

describe('Activity on awaiting-blocked cards', () => {
  test('shows the live activity only for the awaiting card', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(awaiting, plainBlocked), UNUSED_HANDLERS);
    renderer.setSessionProjections({
      w: { status: 'ready', activity: 'idle', outcome: null },
      b: { status: 'ready', activity: 'idle', outcome: null },
    });
    expect(cardNode(root, 'w').querySelector('.board-card-session-status')?.textContent).toBe(
      'Activity: idle',
    );
    expect(cardNode(root, 'b').querySelector('.board-card-session-status')).toBeNull();
  });
});

describe('idle badge', () => {
  test('shows Idle when polling is set and forced review is unset', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const running = seedCard('r', 'running', 'Run', undefined, 'p1', undefined, 'ses');
    renderer.renderBoard({ ...boardOf(running), waitingInputPollSeconds: 5 }, UNUSED_HANDLERS);
    renderer.setSessionProjections({
      r: { status: 'ready', activity: 'idle', outcome: null },
    });
    expect(cardNode(root, 'r').querySelector('.board-card-idle')?.textContent).toBe('Idle');
  });

  test('hides Idle when idle ticks before review are set', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const running = seedCard('r', 'running', 'Run', undefined, 'p1', undefined, 'ses');
    renderer.renderBoard(
      { ...boardOf(running), waitingInputPollSeconds: 5, idleTicksBeforeReview: 2 },
      UNUSED_HANDLERS,
    );
    renderer.setSessionProjections({
      r: { status: 'ready', activity: 'idle', outcome: null },
    });
    expect(cardNode(root, 'r').querySelector('.board-card-idle')).toBeNull();
  });
});
