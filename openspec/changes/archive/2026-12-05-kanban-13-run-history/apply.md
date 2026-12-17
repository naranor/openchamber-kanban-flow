# Apply Receipt — `kanban-13-run-history`

**Branch**: `kanban-13-run-history`
**Worktree**: none; implementation ran directly on the feature branch.

## Baseline

- Pre-implementation baseline on branch: **557** tests passing (`bun test`).

## Red → green log

- **Domain (red)**: `tests/runHistoryDomain.test.ts` — missing `CardRunAttempt`, run close on leave-running, `completeCard` handoff, restart gate on open attempt, `clearCardAssignee` while open; extended persistence/review/session domain tests for event orders.
- **Domain (green)**: `src/domain/board.ts`, `events.ts` — run attempts, `completeCard` algorithm, `buildSessionStartPrompt` parent-run blocks, `card.run_started` / `card.run_ended`.
- **Store (red)**: `tests/runHistoryStore.test.ts` — `runAttempts` key order, malformed attempts, `run_ended` handoff rejection on events.
- **Store (green)**: `boardRepository` parse/serialize; `cardEvents` timeline labels.
- **Service/plugin (red)**: show matrix `runAttempts` / parent `lastCompletedRun`; `kanban_complete` handoff wire.
- **Service/plugin (green)**: `src/service/app.ts`, `src/plugin/index.ts`; rebuilt `service/main.js`, `plugin/index.js`.
- **UI (red)**: Done moves open complete prompt (not move confirm); panel suites expected `movePrompt` on Done; E2E unassign with open run.
- **UI (green)**: `surfaceRenderer` renderer-level `complete` state, `section.card-runs`, `onCompleteCard` in `boardReady`; Start locks complete Confirm; session note for prior session; rebuilt `panel/main.js`, `panel/page.js`.
- **Panel regression fixes**: `confirmCompletePrompt` helper with required summary; timeline expectations for `Run started` / `Run ended` / `Completed`; E2E leave Running before Unassign; scroll assert allows +1 for move select.

## Green gate

- `bun test`: **573** pass, **0** fail (4580 expects).
- `bun run format`, `bun run lint`, `bun run typecheck`, `bun run build`, `bun run verify:manifest`, `bun run check`: exit **0**.
- `openspec validate kanban-13-run-history`: valid.

## Downstream notes

- Slice **14**: typed block + blocked summary on leave-running; do not overload `completionSummary`.
- Slice **18**: stale open attempts → `abandoned` policy builds on leave-running closes here.
- Slice **19**: bulk same-summary reject — no batch API in slice 13; `completionSummary` stays completion-only.

## Deviations recorded

- Complete prompt state lives on `SurfaceRenderer` (`this.complete`), not `detail.completePrompt`, so drag/Move-to **Done** works without an open detail panel (same `holdsDrafts` / Escape rules via `complete.cardId`).