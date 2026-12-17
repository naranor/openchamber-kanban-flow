# Apply Summary — `kanban-09-board-persistence`

## Execution Context

- **Branch:** `kanban-09-board-persistence` (created directly from `master`; no git worktree)
- **Baseline commit:** `4af4969` (`docs(kanban-09): specify board event log persistence and card timeline`)
- **Manifest capabilities (`package.json`):** `["sessions"]` (unchanged; verified by `bun run verify:manifest` and `tests/boardPersistenceSource.test.ts`)

## Red → Green Evidence Log

| Task | Test Suite | Red Observation | Green Verification |
| --- | --- | --- | --- |
| `1.1a` → `1.2` | `tests/boardPersistenceDomain.test.ts` (Part 1) | `1 fail` — `SyntaxError: Export named 'applyBoardCommand' not found in module 'src/domain/index.ts'` | — |
| `1.1b` → `1.2` | `tests/boardPersistenceDomain.test.ts` (Part 2) | `1 fail` — `SyntaxError: Export named 'applyBoardCommand' not found in module 'src/domain/index.ts'` | `6 pass, 0 fail` (90 assertions) |
| `3.1a` → `3.2` | `tests/boardPersistenceStore.test.ts` (Part 1) | `1 fail` — `SyntaxError: Export named 'deserializeEventLog' not found in module 'src/store/index.ts'` | — |
| `3.1b` → `3.2` | `tests/boardPersistenceStore.test.ts` (Part 2) | `1 fail` — `SyntaxError: Export named 'deserializeEventLog' not found in module 'src/store/index.ts'` | `6 pass, 0 fail` (177 assertions) |
| `4.1a` → `4.2` | 13 command/load/UI suites (`surface`, `createCard`, `editCommand`, `moveCommand`, `movePrompt`, `moveButtons`, `commentCommand`, `commentPanel`, `assigneeCommand`, `assigneePanelCommand`, `cardDetail`, `cardDependenciesCommand`, `boardFiltersCommand`) | 44+ failures across two-key `getKeys`/`sets`/`setCalls` and `loadEvents` failure assertions | All 13 suites pass (`0 fail`) |
| `4.1b` → `4.2` | `tests/boardPersistenceCommand.test.ts` (Part 1) | `3 fail` — `0 pass, 3 fail` (`loadEvents` wait, `onSetUserLabel` `nowIso()`, rollback `deletes`) | — |
| `4.1c` → `4.2` | `tests/boardPersistenceCommand.test.ts` (Part 2) | `4 fail` — `0 pass, 4 fail` (`renderer.setEvents is not a function`) | `4 pass, 0 fail` (89 assertions) |
| `5.1` → `5.2` | `tests/boardPersistenceStyles.test.ts` | `1 pass, 1 fail` (missing `.card-event*` CSS rules in `panel/style.css`) | `2 pass, 0 fail` (59 assertions) |
| `6.0` → `6.1b` | `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, `tests/createCard.test.ts` | `70 pass, 3 fail` (missing view-mode trailing `'card-events'` section) | `73 pass, 0 fail` |
| `6.1a` → `6.1b` | `tests/boardPersistenceSource.test.ts`, `tests/boardPersistencePanel.test.ts` | `1 pass, 2 fail, 1 error` (`Cannot find module '../src/ui/formatTime.ts'`, `ENOENT: src/ui/cardEvents.ts`) | `6 pass, 0 fail` (`85 pass, 0 fail` across 7 targeted suites) |
| `7.1`–`7.2` | Full suite + `bun run build` + `bun run check` | — | `579 pass, 0 fail` (4560 expect() calls across 46 files); `bun run check` exit `0` |

## Deviations & Implementation Notes

- **Goals / `queue.md` alignments already specified in `proposal.md` & `design.md` (source goal files untouched):**
  1. Uses the `applyBoardCommand(board, command) -> { board, events }` wrapper instead of modifying existing `BoardState`-returning signatures in `src/domain/board.ts`.
  2. `setBoardFilters` and no-op `setCardAssignee` / `clearCardAssignee` repeats emit `events: []` and skip reading/writing `kanban-flow.events`.
  3. `setUserLabel` emits a single board-scoped `board.user_label_set` event without `cardId` (excluded from `eventsForCard`).
  4. `section.card-events` renders every event of the selected card in reverse append order without an unapproved count cap.
  5. Event records intentionally omit `id` UUIDs and `seq` numbers under the slice 9–10 64 KiB `host.storage` budget.
  6. `panel` and `page` continue writing via `host.storage` through slice 10 before the slice 11 host-service migration (`queue.md` + `goals/design.md` precedence over stray remark).
- **Plan/implementation refinements discovered during Phase C:**
  1. `tests/commentCommand.test.ts` (overlapping cross-surface check): `plan.md` noted expecting only `[board.user_label_set]` on `EVENT_LOG_STORAGE_KEY`, overlooking that the preceding sequential `panel` and `page` `onAddComment` calls already wrote two `card.commented` events and `saveBoard` always reads current `eventsKey` in Step 3 after `loadBoard` resolves. The test verifies the true append-only four-event result (`[card.commented ×3, board.user_label_set]`).
  2. `src/ui/surfaceRenderer.ts` (`setEvents`): includes `if (this.events.length === 0 && events.length === 0) { return; }` so `this.events` is legitimately read in Task `4.2` under `noUnusedLocals` / `noUnusedPrivateClassMembers` without weakening lint/TS configs.

## Open Recommendations (NOT installed — require explicit human approval)

Per `.cursor/rules/no-unapproved-limits.mdc`, no threshold, warning, or cap was installed:
1. **80% storage usage warning** (`52,429` bytes of `GUEST_STORAGE_VALUE_BYTES`) for `kanban-flow.board` and/or `kanban-flow.events`.
2. **Event-log compaction/rotation cap (`N` events)** and/or **card timeline display limit (`M` events)** in `section.card-events`.

## Accepted Risks Summary (Slice 9 until Slice 11)

1. **No multi-key atomic transaction in `host.storage`:** Events-first write + `jsonValuesEqual` compare-before-restore conditional rollback guards validation, 64 KiB overflows, and `storage.set` errors, while a mid-save tab crash or overlapping `panel`+`page` writes remain last-write-wins and can leave appended events as orphan entries tolerated by `deserializeEventLog`.
2. **Two consecutive `get` calls in `ready`:** Concurrent `panel`+`page` edits between `loadBoard` and `loadEvents` may be observed on load; `token !== current` still blocks stale paints.
3. **64 KiB `kanban-flow.events` saturation (~380–450 events):** Logged commands reject (`Event log is too large for host storage: ...`) while `setBoardFilters` and no-op assign/unassign remain operational.
4. **Corrupted `kanban-flow.events` blocks `ready`:** Surfaces error message with `Retry` and zero silent fallback to `[]`.

## Downstream Slice Guidance

Note: per the updated `openspec/goals/hermes-kanban-board/queue.md`, **slices `11`, `14`, `17`, and `20` gained agent tools** alongside their original UI/service responsibilities.

- **Slice 10 (`kanban-10-card-session-start`):** Remains on `host.storage` using the two-key contract; must route session-start through `applyBoardCommand` (`card.moved` `ready -> running` + session-start event) and extend `BoardEvent` / `deserializeEventLog` / `serializeEventLog` additively (slice 9 rejects unknown event kinds).
- **Slice 11 (`kanban-11-agent-board-tools`):** Migrates BOTH `kanban-flow.board` and `kanban-flow.events` to the host service JSON storage (note the host service does not use `host.storage`). Agent tools now also include card creation and card move alongside show, comment, complete, block, and pulse — route agent creation/move through `applyBoardCommand`, support `authorKind: 'agent'` on `card.commented` (keeping `authorKind` optional on slice-9 events), and handle zero-board-mutation events (`heartbeat`).
- **Slices 12–14:** Extend `BoardEvent` / `cascade` validation if new transitions emit cascades or new event kinds. Slice 14 adds agent tools for blocking and unblocking (`block`/`unblock` commands should route through `applyBoardCommand` and the shared event log).
- **Slice 15:** Isolates `kanban-flow.events` per board alongside `kanban-flow.board`.
- **Slice 16:** Adds unread `done`/`blocked` indicators; since slice 9 omits `id`/`seq` under the 64 KiB cap, introduce `seq`/event ids (post-slice 11) or cursor carefully across pruning.
- **Slices 17 & 25:** Slice 17 adds agent tools for triage clarification and decomposition; compose `applyBoardCommand` calls, concatenate `events`, and persist via a single atomic `saveBoard` call.
- **Slice 18:** Routes card rejection/reopening through the same `applyBoardCommand` path as slice 10.
- **Slice 19:** Card deletion/event pruning removes entries where `event.cardId === deletedId` AND `card.linked`/`card.unlinked` where `event.parentId === deletedId`; implement as a dedicated repository pruning operation and revisit the `storage.delete` boundary if queue semantics change.
- **Slices 20–23:** Slice 20 adds agent tools for adding and reading card attachments alongside UI attachment commands; idempotent repeats emit `[]`, and `CARD_UPDATED_FIELDS` extensions must be additive in both event serializers.
- **Slices 24, 26, 27:** Extend `BoardCommandResult`/`BoardEvent` cleanly for non-transition events (pending goal judge, rejected PR checks) and derived timeline metrics.
