## Context

The dispatcher claim pass starts only when an apply, service start, or `POST /v1/dispatcher/tick` enqueues it. `waitingInputPoller` already ticks boards that set `waitingInputPollSeconds`, but that tick only reads session status for waiting-input and idle review. It skips `goal === true`, treats every status rejection as a log line, and does not enqueue a claim.

Phase 1 of claim writes `running` with an open attempt and no `assigneeSessionId`, then calls `sessions.start` outside the mutex. A process crash in that window leaves the card `running`. Service start only claims `ready` cards, so the slot stays taken. `sessions.status` returns `idle` | `busy` | `waiting`. A missing session is `ServiceHostError` with HTTP status 404 (`src` host client in `@openchamber/sdk`). Status 0 is host unavailable, not gone.

`dispatchFailureCount` increments only in `recordStartFailure`, and only when `dispatchFailureLimit` is set. `turn-failed` uses `nudgeMaxAttempts` and then `blockCard`. `handleSessionEvent` answers `{ ok: false }` when `openCatalog` or `writeDocument` throws. The host mutes service events after `ok: false`.

`explainDispatchIdle` lists `dispatcher_off`, `missing_project`, `open_parent`, and `future_schedule`. The board paints `section.board-dispatch-idle` from that list.

## Goals / Non-Goals

**Goals:**

- One claim pass per poller tick when `waitingInputPollSeconds` is set, and no periodic pass when it is unset.
- Reclaim orphan `running` to `ready` on service start and on that tick, then claim in the same pass when the limit does not park the card.
- Start a ready card whose `scheduledAtIso` is already `<= nowIso` from that tick alone.
- Keep the board subscribed: session-event storage failures answer `{ ok: true }`.
- Include goal cards in the poller status loop.
- One counter for start failure, post-nudge `turn-failed`, and orphan reclaim. At the limit, `blocked` / `needs_input` with a reason. Unset limit: no count, warning `limit unset`.

**Non-Goals:**

- No new interval, cap, or `contributes.schedule`.
- No reclaim based on age, `idle`, or `busy`.
- No change to `parentId !== null` or multi-card session-event ignores.
- No goal-judge session and no review policy (W5).
- No change to `ORCHESTRATOR_PROTOCOL`.
- Triage `turn-finished` ("ended without decompose") does not increment the counter.
- A `triage` card with `triageAgentPending` and no session is not an orphan `running` card.

## Decisions

### Tick is the poller

`createWaitingInputPoller` gains a `dispatch(slug)` dependency. At the end of `tick(slug)` it calls `dispatch` once. `main.ts` wires that to `schedulePass(slug, 'claim')`. `reconcile` still arms a timer only for boards whose `waitingInputPollSeconds` is set. No second `timers.every`.

`executeDispatcherPass` still coalesces to one pass per slug per wave. The manual HTTP tick stays.

### Orphan reclaim

`reclaimOrphanRunning` in `src/domain/board.ts` requires `columnId === 'running'`. It closes an open attempt as `abandoned` with no summary when one exists, omits `assigneeSessionId`, and sets `columnId` to `ready`. It does not read the clock and does not increment the counter.

`app.ts` keeps a set of card ids from the moment phase 1 returns a `PreparedClaim` until attach or start-failure handling finishes. Reclaim skips those ids.

No-session reclaim runs at the start of every claim pass, before `prepareNextClaim`, so service start and the tick both do it, and a reclaimed card can be claimed in that pass when it is not parked.

Session-gone reclaim calls `sessions.status` only from service start (`reclaimGoneSessions` before `scheduleStartupClaims`) and from the poller tick. `ServiceHostError.status === 404` reclaims. Any other rejection is logged and leaves the card. The production listener passes the host status port. A service constructed without that port does not call status and does not treat sessions as gone.

Goal cards are part of both the waiting-input list and the gone sweep.

### One counter

`recordDispatchFailure` is the shared tail of `recordStartFailure`, orphan reclaim, running `turn-failed` after the nudge budget, and triage `turn-failed`.

When `dispatchFailureLimit` is unset, the tail writes nothing and the caller keeps today's column outcome (ready after start failure, `blocked` after a running turn failure, `triage` after a triage turn failure).

When it is set, the tail increments `dispatchFailureCount`. If the count is still below the limit, a running card stays on the `ready` result of reclaim or turn rollback. A triage card stays in `triage` with the error and no session. If the count is greater than or equal to the limit, `blockCard` runs with `blockType: 'needs_input'` and the failure reason, and that card is not claimed in the same pass.

Unblock still omits `dispatchFailureCount`.

### Idle warning

`failure_limit_unset` / `limit unset` is a board-level reason with no `cardId` whenever `dispatchFailureLimit` is omitted. It does not suppress claim. UI and `kanban_diagnostics` already print every reason, so they pick up the line without a new route.

### Session events stay timer-free

`handleSessionEvent` logs catalog-read and write failures and returns `{ ok: true }`. It still returns 400 for a body `parseSessionEvent` rejects. Goal cards remain unmatched for events.

## Risks / Trade-offs

- [404 is the only gone signal] → A host that deletes a session with another status will not reclaim until the code is changed. Do not guess other codes.
- [In-flight set is process memory] → A crash clears it, and the restarted process reclaims the no-session card. That is the crash case.
- [Unset limit still blocks turn failures] → D9 says empty means no limit, as today. The new warning is the visible difference. The series-to-blocked acceptance uses a set limit.
- [Goal cards can now be idle-reviewed or waiting-blocked] → The poller uses the same rules as other running cards. The judge session is still W5.
- [Reclaim on every claim pass for no-session cards] → A stuck no-session card is freed by the next wake, not only by the timer. Session-gone still waits for start or a tick, so an unset interval does not poll the host.

## Migration Plan

No document migration. Existing boards omit `dispatchFailureLimit` and `waitingInputPollSeconds` and keep today's "off" behavior, plus the new warning line when the limit key is absent. Rollback is reverting the service and domain functions; stored cards do not gain a new required field.

## Open Questions

None.
