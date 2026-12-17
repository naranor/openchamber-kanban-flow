## 1. Domain reclaim and idle warning

- [x] 1.1 Add `reclaimOrphanRunning` in `src/domain/board.ts` and export it from `src/domain/index.ts`. It requires `running`, omits `assigneeSessionId`, closes an open attempt as `abandoned` with no summary, and does not read the clock or the failure limit.
- [x] 1.2 Add `failure_limit_unset` / `limit unset` to `explainDispatchIdle` when `dispatchFailureLimit` is omitted, after `dispatcher_off` and before per-card reasons. A set limit omits it.
- [x] 1.3 Domain tests: no-session reclaim, session-present reclaim, missing open attempt, idle-reason order, and a set limit with no other reasons returns an empty list.

## 2. Shared failure counter

- [x] 2.1 In `src/service/dispatcher.ts`, route start failure, orphan reclaim, and the counted turn paths through one increment/park helper. Unset limit writes no count. At the limit, `blockCard` `needs_input` with the caller reason and skip that card for the rest of the pass.
- [x] 2.2 Orphan reasons are `Running card has no session` and `Host session is gone`.
- [x] 2.3 Tests: unset reclaim omits the count; limit 1 parks and does not claim; start failure still increments the same count.

## 3. Claim pass and in-flight guard

- [x] 3.1 At the start of each claim pass, reclaim `running` cards with no `assigneeSessionId`, then run `prepareNextClaim`.
- [x] 3.2 Record phase-1 card ids until attach or start-failure handling finishes. Reclaim skips those ids.
- [x] 3.3 Test: a card left `running` without a session after a simulated crash is `ready` and then `running` with a new session when the limit is unset. An in-flight id is not rolled back while `sessions.start` is pending.

## 4. Poller tick

- [x] 4.1 Include `goal === true` running cards in `listWaitingInputTargets`. On 404 (`ServiceHostError.status === 404`) reclaim. Other rejections stay log-and-continue.
- [x] 4.2 After the status loop, call the injected `dispatch(slug)` once. `main.ts` wires it to `schedulePass`. Do not add a timer outside `waitingInputPoller.ts`.
- [x] 4.3 Tests: past `scheduledAtIso` starts on one tick with no HTTP tick and no apply; unset interval arms no timer; goal `waiting` blocks; non-404 rejection does not reclaim.

## 5. Service start sweep

- [x] 5.1 `listen` passes host `sessions.status` into the service. Before startup claims, 404 on every `running` session (including goal, including when the poll interval is unset) reclaims. No port means no status calls.
- [x] 5.2 Test the startup crash acceptance and the 404 acceptance on a fake host.

## 6. Session events

- [x] 6.1 `handleSessionEvent` answers `{ ok: true }` when `openCatalog` or `writeDocument` throws, and logs the error. 400 and 401 stay.
- [x] 6.2 After the recovery nudge budget, a `running` `turn-failed` uses the shared counter: unset limit still blocks with no count; under the limit the card is `ready` and the session is best-effort stopped; at the limit the card is `blocked` with the turn reason. Nudges still do not increment.
- [x] 6.3 Triage `turn-failed` uses the same counter. Triage `turn-finished` does not increment. Goal session events stay ignored.
- [x] 6.4 Tests: catalog failure is `{ ok: true }`; two `turn-failed` events with limit 2 and `nudgeMaxAttempts` 1 end `blocked` with no unblock call.

## 7. Check

- [x] 7.1 Update idle and diagnostics assertions that list every reason on a board that omits `dispatchFailureLimit` (`tests/dispatchReadiness.test.ts`, `tests/plugin.test.ts`).
- [x] 7.2 Run `bun test` and `bun run check`. Fix failures in code, not in linter config. Do not add a cap, a timeout, or a second interval.
