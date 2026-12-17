## Design Summary

A running card that lost its session, and a ready card whose `scheduledAtIso` is already past, stay stuck until some other event wakes the board. This change reclaims orphan `running` cards on service start and on the existing `waitingInputPollSeconds` timer, runs a dispatcher claim pass on that same tick, and counts start failure, turn failure, and orphan reclaim on the one existing `dispatchFailureLimit`. Empty interval means no tick. Empty limit means no park, and the board shows `limit unset`.

## Alternatives Considered

### Alternative A: New cron via `service.schedule`

- **Approach**: Declare `contributes.schedule` and call `POST /v1/dispatcher/tick` on a new interval.
- **Pros**: The tick route already exists. A cron expression is visible in the manifest.
- **Cons**: `board-dispatcher` forbids an unattended timer without an approved `service.schedule`. D2=A forbids a new number. A second clock would drift from the waiting-input poller.
- **Why not chosen**: D2=A reuses `waitingInputPollSeconds`. Unset stays off. No new interval.

### Alternative B: Time-based stale claim

- **Approach**: Treat `running` as orphan when `updatedAtIso` or the open attempt is older than a threshold.
- **Pros**: No host status call. A hung `busy` session would also free the slot.
- **Cons**: D3=A forbids a time threshold. A live phase-1 claim has no session id for a short time and would be reclaimed while `sessions.start` is in flight. A `busy` session is not gone.
- **Why not chosen**: D3=A is session fact only: missing `assigneeSessionId`, or the host says the session is gone.

### Alternative C: Same poller interval, session-fact reclaim, one failure counter

- **Approach**: The waiting-input poller, already the only timer, enqueues one claim pass on each tick when `waitingInputPollSeconds` is set. Every claim pass first returns `running` cards with no session to `ready`, skipping ids this process has between phase-1 and attach. Service start and that tick also call `sessions.status`; HTTP 404 is "session gone" and reclaims the same way. Start failure, `turn-failed` after the existing nudge budget, and orphan reclaim share `dispatchFailureCount` / `dispatchFailureLimit`. At the limit the card is `blocked` with `needs_input` and a reason. Unset limit writes no count. The board idle section shows `limit unset` whenever the key is omitted. Session-event catalog and write failures answer `{ ok: true }` so the host does not mute the service. The poller status loop includes `goal === true` cards.
- **Pros**: Matches D2=A, D3=A, and D9=A. No new setting, no new number, no `contributes.schedule`. A crash between claim and attach is fixed on the next start without waiting for a guest. A past schedule starts on the tick with no other event.
- **Cons**: A session that is `busy` or `idle` but will never emit a turn is not reclaimed. Goal judging stays in W5, so session events still ignore `goal === true`. `parentId !== null` and ambiguous multi-card matches stay ignored.
- **Why not chosen**: This is the chosen approach.

## Agreed Approach

Alternative C. D2=A: the tick interval is `waitingInputPollSeconds`. Unset means the poller arms no timer and the service enqueues no periodic claim pass. D3=A: orphan `running` is no `assigneeSessionId`, or `sessions.status` rejects with `ServiceHostError.status === 404`. No timestamp is compared. Reclaim runs on service start and on each tick, and also at the start of every claim pass for the no-session case so a startup claim can start the card in that same pass. D9=A: one counter. Unset limit does not park and does not write `dispatchFailureCount`. The visible warning text is exactly `limit unset`.

An in-process phase-1 claim is not an orphan. The service remembers those card ids until attach or start-failure rollback and does not reclaim them. That guard is not a time threshold.

`turn-failed` still spends `nudgeMaxAttempts` before it counts. Empty replies and open-parent blocks stay on their current path and do not increment the counter. When the limit is unset, a counted turn failure still blocks as it does today. When the limit is set and the new count is below it, the card returns to `ready` (attempt `abandoned`, session omitted) and a claim pass may start it. When the count reaches the limit, `blockCard` uses `needs_input` and the failure reason.

## Key Decisions

- Periodic claim uses the poller timer in `src/service/waitingInputPoller.ts`. `src/service/app.ts` and `src/service/sessionEvents.ts` stay free of `setTimeout` and `setInterval`.
- `POST /v1/dispatcher/tick` stays a manual wake. It is not the clock.
- No-session reclaim is domain state inside the claim pass. Session-gone reclaim needs the status port and runs on service start and on each poller tick. Other status errors are logged and do not reclaim. `idle`, `busy`, and `waiting` are not gone.
- Reclaim moves `running` to `ready`, closes an open attempt as `abandoned` without a summary, and omits `assigneeSessionId`. Then the shared counter runs. A card parked at the limit ends in `blocked` and is not claimed on that pass.
- Goal cards are included in the poller. Session events still ignore `goal === true` (W5).
- Session-event `openCatalog` or `writeDocument` failure is logged and answered `200` `{ ok: true }`. Unparsable bodies stay HTTP 400. Missing Bearer stays 401.
- Triage `turn-failed` uses the same counter. Under the limit the card stays in `triage` and can be claimed again. At the limit it is blocked. `turn-finished` on a triage card keeps today's retry and does not increment.
- `explainDispatchIdle` adds `{ code: 'failure_limit_unset', message: 'limit unset' }` with no `cardId` when `dispatchFailureLimit` is omitted, after `dispatcher_off` when that reason exists, and before per-card reasons. A set limit omits that reason. The warning does not stop claims.
- Diagnostics and the board section render that reason with the existing line format. `ORCHESTRATOR_PROTOCOL` is left unchanged.

## Open Questions

- None. D2, D3, and D9 are locked. W5 review policy, goal judge, and W6 roles stay out.
