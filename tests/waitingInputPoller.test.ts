import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ServiceHostError } from '@openchamber/sdk';
import type { WaitingInputRef, WaitingInputTarget } from '../src/service/app.ts';
import type { ServiceSessionStatus } from '../src/service/hostSessions.ts';
import { createWaitingInputPoller } from '../src/service/waitingInputPoller.ts';

interface FakeTimer {
  readonly seconds: number;
  readonly run: () => void;
  stopped: boolean;
}

function fakeTimers() {
  const timers: FakeTimer[] = [];
  return {
    timers,
    api: {
      every: (seconds: number, run: () => void) => {
        const timer: FakeTimer = { seconds, run, stopped: false };
        timers.push(timer);
        return () => {
          timer.stopped = true;
        };
      },
    },
    live: () => timers.filter((timer) => !timer.stopped),
  };
}

const target = (
  cardId: string,
  sessionId: string,
  slug = 'default',
  pollSeconds = 5,
  column: WaitingInputTarget['column'] = 'blocked',
  extra: Partial<WaitingInputTarget> = {},
) => ({ slug, cardId, sessionId, pollSeconds, column, ...extra }) satisfies WaitingInputTarget;

function setup(
  initial: readonly WaitingInputTarget[],
  statuses: Record<string, ServiceSessionStatus>,
) {
  const state = { targets: initial };
  const statusCalls: string[] = [];
  const resumed: WaitingInputRef[] = [];
  const blocked: WaitingInputRef[] = [];
  const idleReviews: WaitingInputRef[] = [];
  const finishedReviews: WaitingInputRef[] = [];
  const idleSets: Array<{ slug: string; cardIds: readonly string[] }> = [];
  const reclaimed: WaitingInputRef[] = [];
  const dispatches: string[] = [];
  const logs: string[] = [];
  const clock = fakeTimers();
  const poller = createWaitingInputPoller({
    list: async () => state.targets,
    boards: async () => [],
    resume: async (ref) => {
      resumed.push(ref);
      return true;
    },
    block: async (ref) => {
      blocked.push(ref);
      return true;
    },
    reviewIdle: async (ref) => {
      idleReviews.push(ref);
      return true;
    },
    finishReviewTurn: async (ref) => {
      finishedReviews.push(ref);
      return true;
    },
    setIdle: (slug, cardIds) => {
      idleSets.push({ slug, cardIds });
    },
    reclaimGone: async (ref) => {
      reclaimed.push(ref);
      return true;
    },
    dispatch: (slug) => {
      dispatches.push(slug);
    },
    deadline: async (_timeoutMs, run) => run(),
    status: async (sessionId) => {
      statusCalls.push(sessionId);
      const value = statuses[sessionId];
      if (value === undefined) throw new Error(`status failed for ${sessionId}`);
      return value;
    },
    timers: clock.api,
    log: (message) => logs.push(message),
  });
  return {
    state,
    statusCalls,
    resumed,
    blocked,
    idleReviews,
    finishedReviews,
    idleSets,
    reclaimed,
    dispatches,
    logs,
    clock,
    poller,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('waiting-input poller', () => {
  test('no targets: no timer and no status call', async () => {
    const h = setup([], {});
    await h.poller.reconcile();
    expect(h.clock.timers).toHaveLength(0);
    expect(h.statusCalls).toHaveLength(0);
  });

  test('arms one timer per board with its seconds', async () => {
    const h = setup([target('a', 's1'), target('b', 's2'), target('c', 's3', 'ops', 9)], {
      s1: 'idle',
      s2: 'idle',
      s3: 'idle',
    });
    await h.poller.reconcile();
    expect(h.clock.timers.map((timer) => timer.seconds).sort()).toEqual([5, 9]);
    await h.poller.reconcile();
    expect(h.clock.timers).toHaveLength(2);
    expect(h.statusCalls).toHaveLength(0);
  });

  test('stop policy does not resume a busy blocked card', async () => {
    const h = setup([target('a', 's1', 'default', 5, 'blocked', { resumeOnBusy: false })], {
      s1: 'busy',
    });
    await h.poller.tick('default');
    expect(h.resumed).toHaveLength(0);
  });

  test('busy resumes; waiting and idle do not', async () => {
    const h = setup([target('a', 's1'), target('b', 's2'), target('c', 's3')], {
      s1: 'busy',
      s2: 'waiting',
      s3: 'idle',
    });
    await h.poller.reconcile();
    h.clock.timers[0]?.run();
    await flush();
    expect(h.statusCalls).toEqual(['s1', 's2', 's3']);
    expect(h.resumed.map((ref) => [ref.slug, ref.cardId, ref.sessionId])).toEqual([
      ['default', 'a', 's1'],
    ]);
  });

  test('running card: waiting blocks it; busy and idle do not', async () => {
    const h = setup(
      [
        target('a', 's1', 'default', 5, 'running'),
        target('b', 's2', 'default', 5, 'running'),
        target('c', 's3', 'default', 5, 'running'),
      ],
      { s1: 'waiting', s2: 'busy', s3: 'idle' },
    );
    await h.poller.tick('default');
    expect(h.statusCalls).toEqual(['s1', 's2', 's3']);
    expect(h.blocked.map((ref) => ref.cardId)).toEqual(['a']);
    expect(h.resumed).toHaveLength(0);
  });

  test('blocked card is never blocked again and running card is never resumed', async () => {
    const h = setup(
      [target('a', 's1', 'default', 5, 'blocked'), target('b', 's2', 'default', 5, 'running')],
      { s1: 'waiting', s2: 'busy' },
    );
    await h.poller.tick('default');
    expect(h.blocked).toHaveLength(0);
    expect(h.resumed).toHaveLength(0);
  });

  test('a running target arms a timer too', async () => {
    const h = setup([target('a', 's1', 'default', 5, 'running')], { s1: 'busy' });
    await h.poller.reconcile();
    expect(h.clock.live()).toHaveLength(1);
    expect(h.statusCalls).toHaveLength(0);
  });

  test('a failing status is logged and does not stop the other cards', async () => {
    const h = setup([target('a', 's1'), target('b', 's2')], { s2: 'busy' });
    await h.poller.reconcile();
    await h.poller.tick('default');
    expect(h.logs).toEqual(['Waiting-input poll failed for card a: status failed for s1']);
    expect(h.resumed.map((ref) => ref.cardId)).toEqual(['b']);
  });

  test('changed seconds re-arm; cleared setting disarms', async () => {
    const h = setup([target('a', 's1', 'default', 5)], { s1: 'idle' });
    await h.poller.reconcile();
    h.state.targets = [target('a', 's1', 'default', 7)];
    await h.poller.reconcile();
    expect(h.clock.timers.map((timer) => [timer.seconds, timer.stopped])).toEqual([
      [5, true],
      [7, false],
    ]);
    h.state.targets = [];
    await h.poller.reconcile();
    expect(h.clock.live()).toHaveLength(0);
  });

  test('a tick only looks at its own board', async () => {
    const h = setup([target('a', 's1'), target('c', 's3', 'ops')], { s1: 'busy', s3: 'busy' });
    await h.poller.tick('ops');
    expect(h.statusCalls).toEqual(['s3']);
  });

  test('stop clears every timer', async () => {
    const h = setup([target('a', 's1'), target('c', 's3', 'ops')], {});
    await h.poller.reconcile();
    h.poller.stop();
    expect(h.clock.live()).toHaveLength(0);
  });

  test('idle ticks force review; an unset limit only marks idle', async () => {
    const limited = setup(
      [target('a', 's1', 'default', 5, 'running', { idleTicksBeforeReview: 2 })],
      { s1: 'idle' },
    );
    await limited.poller.tick('default');
    expect(limited.idleReviews).toHaveLength(0);
    expect(limited.idleSets).toEqual([{ slug: 'default', cardIds: [] }]);
    await limited.poller.tick('default');
    expect(limited.idleReviews.map((ref) => ref.cardId)).toEqual(['a']);
    expect(limited.idleSets.at(-1)?.cardIds).toEqual([]);

    const open = setup([target('b', 's2', 'default', 5, 'running')], { s2: 'idle' });
    await open.poller.tick('default');
    expect(open.idleReviews).toHaveLength(0);
    expect(open.idleSets).toEqual([{ slug: 'default', cardIds: ['b'] }]);
  });

  test('busy resets the idle streak', async () => {
    const statuses: Record<string, ServiceSessionStatus> = { s1: 'idle' };
    const h = setup(
      [target('a', 's1', 'default', 5, 'running', { idleTicksBeforeReview: 2 })],
      statuses,
    );
    await h.poller.tick('default');
    statuses.s1 = 'busy';
    await h.poller.tick('default');
    statuses.s1 = 'idle';
    await h.poller.tick('default');
    expect(h.idleReviews).toHaveLength(0);
    await h.poller.tick('default');
    expect(h.idleReviews.map((ref) => ref.cardId)).toEqual(['a']);
  });

  test('review idle with hasTurnFinished finishes the claim', async () => {
    const h = setup([target('r', 'rev-1', 'default', 5, 'review', { hasTurnFinished: true })], {
      'rev-1': 'idle',
    });
    await h.poller.tick('default');
    expect(h.finishedReviews.map((ref) => ref.cardId)).toEqual(['r']);
    expect(h.idleReviews).toHaveLength(0);
  });

  test('review idle without hasTurnFinished does not finish', async () => {
    const h = setup([target('r', 'rev-1', 'default', 5, 'review')], { 'rev-1': 'idle' });
    await h.poller.tick('default');
    expect(h.finishedReviews).toHaveLength(0);
  });

  test('review busy does not finish even with hasTurnFinished', async () => {
    const h = setup([target('r', 'rev-1', 'default', 5, 'review', { hasTurnFinished: true })], {
      'rev-1': 'busy',
    });
    await h.poller.tick('default');
    expect(h.finishedReviews).toHaveLength(0);
  });

  test('a failing list inside a timer tick is logged, not thrown', async () => {
    const clock = fakeTimers();
    const logs: string[] = [];
    let failing = false;
    const poller = createWaitingInputPoller({
      list: async () => {
        if (failing) throw new Error('catalog down');
        return [target('a', 's1')];
      },
      boards: async () => [],
      resume: async () => true,
      block: async () => true,
      reviewIdle: async () => true,
      finishReviewTurn: async () => true,
      setIdle: () => undefined,
      reclaimGone: async () => true,
      dispatch: () => undefined,
      deadline: async (_timeoutMs, run) => run(),
      status: async () => 'busy',
      timers: clock.api,
      log: (message) => logs.push(message),
    });
    await poller.reconcile();
    failing = true;
    clock.timers[0]?.run();
    await flush();
    expect(logs).toEqual(['Waiting-input tick failed: catalog down']);
  });

  test('404 on a running card reclaims once and the tick dispatches once', async () => {
    const reclaimed: WaitingInputRef[] = [];
    const dispatches: string[] = [];
    const logs: string[] = [];
    const poller = createWaitingInputPoller({
      list: async () => [target('a', 's1', 'default', 5, 'running')],
      boards: async () => [{ slug: 'default', pollSeconds: 5 }],
      resume: async () => true,
      block: async () => true,
      reviewIdle: async () => true,
      finishReviewTurn: async () => true,
      setIdle: () => undefined,
      reclaimGone: async (ref) => {
        reclaimed.push(ref);
        return true;
      },
      dispatch: (slug) => {
        dispatches.push(slug);
      },
      deadline: async (_timeoutMs, run) => run(),
      status: async () => {
        throw new ServiceHostError('missing', 'not_found', 404);
      },
      timers: fakeTimers().api,
      log: (message) => logs.push(message),
    });
    await poller.tick('default');
    expect(reclaimed.map((ref) => ref.cardId)).toEqual(['a']);
    expect(dispatches).toEqual(['default']);
    expect(logs).toHaveLength(0);
  });

  test('a non-404 status error is logged and does not reclaim', async () => {
    const reclaimed: WaitingInputRef[] = [];
    const logs: string[] = [];
    const poller = createWaitingInputPoller({
      list: async () => [target('a', 's1', 'default', 5, 'running')],
      boards: async () => [],
      resume: async () => true,
      block: async () => true,
      reviewIdle: async () => true,
      finishReviewTurn: async () => true,
      setIdle: () => undefined,
      reclaimGone: async (ref) => {
        reclaimed.push(ref);
        return true;
      },
      dispatch: () => undefined,
      deadline: async (_timeoutMs, run) => run(),
      status: async () => {
        throw new ServiceHostError('unavailable', 'host_unavailable', 0);
      },
      timers: fakeTimers().api,
      log: (message) => logs.push(message),
    });
    await poller.tick('default');
    expect(reclaimed).toHaveLength(0);
    expect(logs[0]).toContain('Waiting-input poll failed for card a');
  });
});

describe('timer ownership', () => {
  test('only main.ts creates real timers', () => {
    for (const file of ['app.ts', 'sessionEvents.ts', 'waitingInputPoller.ts', 'hostSessions.ts']) {
      expect(readFileSync(`src/service/${file}`, 'utf8')).not.toMatch(/setTimeout|setInterval/);
    }
    expect(readFileSync('src/service/main.ts', 'utf8')).toMatch(/setInterval/);
  });
});
