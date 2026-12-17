## Why

A running card that lost its session keeps the slot forever, and a ready card whose schedule is already past never starts unless some other event wakes the dispatcher. Turn failures do not share the start-failure counter, and `ok: false` on a session event mutes later deliveries. This change reclaims those cards on service start and on the existing poll interval, starts due schedules from that tick, and parks the card when one configured failure limit is reached.

## What Changes

**Dispatcher tick**
- From: `waitingInputPoller` only reads session status. Nothing calls the dispatcher on a timer. `scheduledAtIso` in the past waits for another wake.
- To: when `waitingInputPollSeconds` is set, each poller tick enqueues one claim pass. When it is unset, there is no periodic pass. A due schedule is claimed on that tick with no other event.
- Reason: D2=A. No new interval and no `contributes.schedule`.
- Impact: non-breaking for boards that omit the poll setting.

**Orphan running**
- From: service start claims only `ready`. A `running` card with no `assigneeSessionId` stays `running`.
- To: no `assigneeSessionId`, or `sessions.status` HTTP 404, returns the card to `ready` on service start and on the tick. No time threshold. A phase-1 claim still in this process is not reclaimed.
- Reason: D3=A.
- Impact: the next claim pass can start the card when the failure limit does not park it.

**Turn delivery**
- From: catalog read or write failure answers `{ ok: false }`. The poller skips `goal === true`. A lost turn leaves the card `running`.
- To: those failures answer `{ ok: true }` and are logged. The poller includes goal cards. A session the host reports gone is reclaimed even though no turn event arrived.
- Reason: G16. The host mutes the service after `ok: false`.
- Impact: tests that expect `{ ok: false }` on storage failure change. Goal session events stay ignored.

**Failure counter**
- From: `dispatchFailureCount` moves only on start failure. A turn failure blocks after nudges even when a limit is set. An unset limit is invisible.
- To: start failure, post-nudge `turn-failed`, and orphan reclaim share `dispatchFailureLimit`. Reaching it blocks with `needs_input` and a reason. Unset writes no count and the board shows `limit unset`.
- Reason: D9=A.
- Impact: with a set limit, a series of turn failures reaches `blocked` without a person freeing the slot. Unset limit still blocks a turn failure as today.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `board-dispatcher`: periodic claim on the poll interval, orphan reclaim, shared failure counter, `limit unset` idle reason.
- `board-service`: service start sweeps gone sessions; triage `turn-failed` uses the shared counter; the listener passes the status port.
- `waiting-input-session-resume`: the same tick enqueues a claim pass; goal cards are polled; HTTP 404 reclaims.
- `session-turn-review`: storage failures answer `{ ok: true }`; a counted `turn-failed` follows the shared limit.

## Impact

- `src/domain/board.ts`, `src/domain/dispatchIdle.ts`, `src/domain/index.ts`
- `src/service/dispatcher.ts`, `src/service/app.ts`, `src/service/waitingInputPoller.ts`, `src/service/main.ts`, `src/service/sessionEvents.ts` only if a plan kind is required
- `src/ui/surfaceRenderer.ts` only if the idle section already renders `explainDispatchIdle` (no new widget)
- Tests for dispatcher, poller, session events, idle reasons, and the plugin diagnostics line
- No new apply type, no new setting, no model call, no worktree
