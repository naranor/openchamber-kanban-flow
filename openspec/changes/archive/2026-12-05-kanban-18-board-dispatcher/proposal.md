## Why

Ready cards still wait for a human «Старт» even though the sole-writer keep-running service already owns the board document. Queue entry 18 requires that service to claim eligible `ready` cards (closed parents, priority then age), start sessions with the same domain gates and prompt as slice 10, enforce board-configured concurrency and claim TTL from heartbeats, record start failures across passes then park via slice-14 block semantics, and honor `scheduledAtIso` — without inventing numeric defaults or a second store. Goal “retries” means failure counts between passes, not an inner retry loop on the same card inside one pass.

## What Changes

**Board dispatcher (service claim / stale passes)**
- From: Service applies guest/plugin commands only; no auto claim; no `sessionControl`.
- To: Service runs **claim+stale** passes after readiness/capacity-changing applies (including `createCard` into ready, assignee set/clear on ready, `updateCard` priority on ready, moves/cascades, `startCardSession`, complete/block/unblock/`linkCardParent`/`unlinkCardParent`, `requestReview`/`returnFromReview`, dispatcher settings, schedule, triage composites) and via `POST /v1/dispatcher/tick` (Bearer auth like other routes; `{ boardSlug? }`; non-archived boards; same 404s as document). **Stale-only** after `heartbeatCard`. Comment-only / board-deep-equal applies do not enqueue. Claim only when `maxConcurrentRunning` is set (per-project alone → no claim; UI says global cap required). Host `sessions.start` outside mutex; apply under mutex; coalesce ≤1 pending pass per slug per wave. Preflight uses guest `GUEST_ATTACH_*` bounds + `validateCardReadyToStart` + `buildSessionStartPrompt`, then `sessions.start({ prompt, projectId, title })` (SDK has no `worktree` flag — intentional API difference from guest `worktree: true`; same prompt/gates/`startCardSession` events). Start failure increments `dispatchFailureCount` only when `dispatchFailureLimit` is set; at limit → `blockCard` `needs_input` (destination `blocked` or `triage` per slice 14). Orphan apply-after-start errors MUST name `sessionId` (+ `directory` when present) and increment when limit set. No inner retry of the same card in one pass. Lowering caps does not stop running sessions. No `service.schedule` until a cron is user-approved.
- Reason: Queue 18 + archived 08/10/11/13/14 notes.
- Impact: Additive; both surfaces observe moves via existing live reload; service rebuild. Verify MUST cover tick + post-apply wakes; MUST NOT assert unattended idle TTL without approved schedule.

**Dispatcher settings and schedule fields**
- From: No board concurrency/TTL/failure settings; no card schedule; no failure count.
- To: Board `maxConcurrentRunning`, `maxConcurrentRunningPerProject`, `dispatchFailureLimit`, `claimTtlMs` (omit-when-unset). Card `scheduledAtIso`, `dispatchFailureCount` (omit when 0; only written when failure limit set). Wire/BoardCommand `setBoardDispatcherSettings` and `setCardSchedule` (`null` clears schedule). Domain-only `releaseStaleDispatchClaim` (not in `APPLY_TYPES`): `abandoned` no summary; omit `assigneeSessionId`; preserve project; no failure increment. Events: `board.dispatcher_settings_set`, `card.schedule_set`; stale emits run_ended+moved like leave-running writers. Guest UI: `section.board-dispatcher-settings` in filters strip; card schedule field. Show JSON + `kanban_show` MUST include `scheduledAtIso` / `dispatchFailureCount` when set (omit when absent). Caps unset → behavior matches pre-18 for claiming (none).
- Reason: Queue board-configured limits; no hardcodes.
- Impact: Domain/store/UI/service; `APPLY_TYPES` 25→27; `BoardCommand` primitives 22→25.

## Capabilities

### New Capabilities
- `board-dispatcher`: Claim/stale rules, ordering via `compareCards`, caps, failure/park, TTL clocks, tick route, wake matrix + coalesce, mutex split, service start adapter, race with guest Start (re-validate under mutex before apply; skip if no longer ready / has open attempt / session already set).

### Modified Capabilities
- `board-service`: `sessionControl: {}` contribute (capabilities stay `['sessions','prompt','model']`); still no `schedule`; `APPLY_TYPES` 25→27; tick route; show JSON fields; pass orchestration.
- `board-persistence`: Fields + serialize; primitives 22→25 (`setBoardDispatcherSettings`, `setCardSchedule`, `releaseStaleDispatchClaim`); events above.
- `session-start`: Shared domain helpers; successful start clears `dispatchFailureCount`; service path documented vs guest; purity allows `src/service/**` host sessions.
- `run-history`: Stale dedicated close as `abandoned` without summary.
- `block-unblock`: Park reuses `blockCard` / same-reason triage.
- `agent-board-tools`: Service `APPLY_TYPES` count twenty-seven; plugin twelve tool ids unchanged; show lines for schedule/failure count when set; heartbeat stays event-only lease signal.
- `board-columns`: Manifest `sessionControl`; purity exception `src/service/**`.
- `board-filters`: Host `section.board-dispatcher-settings` (after auto-decompose); settings are not `BoardFilters` keys.
- `multi-board`: Per-slug settings; tick skips archived.
- `live-board`: Do not re-own reload.
- `card-assignee` / `card-move`: Stale omit session id differs from raw leave-running preserve; other commands preserve new fields.
- `card-editing`: Schedule field + `holdsDrafts` for schedule/settings busy (same pattern as triage busy).
- `card-creation`: Create into ready enqueues claim+stale wake.

## Impact

- `src/domain`, `src/store`, `src/service` (pass, hostSessions, tick), `src/ui`, `package.json` `sessionControl`, tests; rebuild service/panel/plugin artifacts.
- Non-goals: invented numeric defaults/cron; `sessions.stop` on stale; project-list mirror; bulk/attachments/goal-loop; foreign dirty staging; unattended idle TTL without approved schedule.
