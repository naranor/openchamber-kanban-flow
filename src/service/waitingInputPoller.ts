import type { WaitingInputRef, WaitingInputTarget } from './app.ts';
import { isSessionGone, type ServiceSessionStatusPort } from './hostSessions.ts';

// Timers and host deadlines are injected: this module never owns a real timer, only `main.ts` does.
export type PollerTimers = {
  readonly every: (seconds: number, run: () => void) => () => void;
};

export type HostDeadline = <T>(timeoutMs: number | undefined, run: () => Promise<T>) => Promise<T>;

export interface PollBoard {
  readonly slug: string;
  readonly pollSeconds: number;
}

export interface WaitingInputPollerDeps {
  readonly list: () => Promise<readonly WaitingInputTarget[]>;
  readonly boards: () => Promise<readonly PollBoard[]>;
  readonly resume: (target: WaitingInputRef) => Promise<boolean>;
  readonly block: (target: WaitingInputRef) => Promise<boolean>;
  readonly reviewIdle: (target: WaitingInputRef) => Promise<boolean>;
  readonly finishReviewTurn: (target: WaitingInputRef) => Promise<boolean>;
  readonly setIdle: (slug: string, cardIds: readonly string[]) => void;
  readonly reclaimGone: (target: WaitingInputRef) => Promise<boolean>;
  readonly dispatch: (slug: string) => void;
  readonly status: ServiceSessionStatusPort['status'];
  readonly deadline: HostDeadline;
  readonly timers: PollerTimers;
  readonly log: (message: string) => void;
}

export interface WaitingInputPoller {
  readonly reconcile: () => Promise<void>;
  readonly tick: (slug: string) => Promise<void>;
  readonly stop: () => void;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function streakKey(target: WaitingInputRef): string {
  return `${target.slug}\0${target.cardId}`;
}

// Polls host status for Blocked and Running cards on boards that set a poll interval.
// Idle streaks live in memory. A set idle-tick limit forces review; an unset limit only marks idle.
export function createWaitingInputPoller(deps: WaitingInputPollerDeps): WaitingInputPoller {
  const armed = new Map<string, { readonly seconds: number; readonly stop: () => void }>();
  const idleStreak = new Map<string, number>();

  function clearStreak(target: WaitingInputRef): void {
    idleStreak.delete(streakKey(target));
  }

  async function tick(slug: string): Promise<void> {
    const targets = (await deps.list()).filter((target) => target.slug === slug);
    const idleIds: string[] = [];
    for (const target of targets) {
      try {
        const status = await deps.deadline(target.hostCallTimeoutMs, () =>
          deps.status(target.sessionId),
        );
        if (target.column === 'blocked') {
          if (status === 'busy') {
            clearStreak(target);
            if (target.resumeOnBusy !== false) {
              await deps.resume(target);
            }
          }
          continue;
        }
        if (target.column === 'review') {
          if (status === 'busy' || status === 'waiting') {
            clearStreak(target);
            continue;
          }
          if (status === 'idle' && target.hasTurnFinished === true) {
            clearStreak(target);
            await deps.finishReviewTurn(target);
          }
          continue;
        }
        if (status === 'waiting') {
          clearStreak(target);
          await deps.block(target);
          continue;
        }
        if (status === 'busy') {
          clearStreak(target);
          continue;
        }
        const next = (idleStreak.get(streakKey(target)) ?? 0) + 1;
        idleStreak.set(streakKey(target), next);
        const limit = target.idleTicksBeforeReview;
        if (limit !== undefined && next >= limit) {
          clearStreak(target);
          await deps.reviewIdle(target);
          continue;
        }
        if (limit === undefined) {
          idleIds.push(target.cardId);
        }
      } catch (reason) {
        if (isSessionGone(reason) && target.column === 'running') {
          await deps.reclaimGone(target);
          continue;
        }
        deps.log(`Waiting-input poll failed for card ${target.cardId}: ${messageOf(reason)}`);
      }
    }
    deps.setIdle(slug, idleIds);
    deps.dispatch(slug);
  }

  async function reconcile(): Promise<void> {
    const wanted = new Map<string, number>();
    for (const board of await deps.boards()) {
      wanted.set(board.slug, board.pollSeconds);
    }
    for (const target of await deps.list()) {
      wanted.set(target.slug, target.pollSeconds);
    }
    for (const [slug, entry] of [...armed]) {
      if (wanted.get(slug) !== entry.seconds) {
        entry.stop();
        armed.delete(slug);
      }
    }
    for (const [slug, seconds] of wanted) {
      if (armed.has(slug)) continue;
      armed.set(slug, {
        seconds,
        stop: deps.timers.every(seconds, () => {
          tick(slug).catch((reason) => deps.log(`Waiting-input tick failed: ${messageOf(reason)}`));
        }),
      });
    }
  }

  function stop(): void {
    for (const entry of armed.values()) entry.stop();
    armed.clear();
    idleStreak.clear();
  }

  return { reconcile, tick, stop };
}
