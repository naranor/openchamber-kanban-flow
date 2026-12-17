## 1. Placement and Start gate

- [x] 1.1 Change `placementColumnIds` so missing `triageSpecified` does not force Triage-only when `columnId !== 'triage'`; while in `triage`, return empty exits
- [x] 1.2 Update `assertColumnPlacement` so public leave from Triage throws `Card requires triage`; unmarked → Ready succeeds
- [x] 1.3 Remove `triageSpecified` check from `validateCardReadyToStart`
- [x] 1.4 Unit tests: unmarked Ready placement/Start/`startCardSession`; create-in-Ready; Triage leave refused; move into Triage without reason/event; unmarked promote; living activeError/review rows unchanged
- [x] 1.5 Regression: same-reason `blockCard`→triage emits `card.blocked` only; unmarked `unblockCard`→triage; auto-decompose not enqueued on `requestTriage`/move into triage

## 2. requestTriage domain and events

- [x] 2.1 Add `requestTriage` domain command (validation, fields, leave-running blocked, done/archived without child reopen)
- [x] 2.2 Wire `BoardCommand` + `applyBoardCommand` events (`run_ended` → `triage_requested` → `moved`)
- [x] 2.3 Persist/serialize `card.triage_requested`; `eventsForCard`; timeline label
- [x] 2.4 Unit tests for requestTriage edges and events

## 3. Service and plugin

- [x] 3.1 Add `requestTriage` to `APPLY_TYPES` and wire inject `nowIso`
- [x] 3.2 Add `kanban_request_triage` tool (15 tools, boardSlug); rebuild plugin
- [x] 3.3 Tests for apply allowlist, tool, and `kanban_move` from triage refusal

## 4. Verify

- [x] 4.1 `bun run check` green
- [x] 4.2 Rebuild panel bundles for timeline label / empty Triage move UI
