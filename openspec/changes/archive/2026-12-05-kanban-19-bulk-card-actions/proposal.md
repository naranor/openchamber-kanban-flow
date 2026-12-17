## Why

Operators still change status, archive, reassign, or remove cards one at a time while dependency gates, completion summaries, and the event journal make multi-card cleanup error-prone. Queue entry 19 requires multi-select with a bulk bar (status, archive, project, delete), confirmations aligned with living drag/complete/block UX, dedicated `deleteCard` that prunes links/events and recounts `todo→ready`, and partial-success reporting — now that slices 8–18 locked delete/prune/`seq`/same-summary obligations. Clarifications beyond bare queue text: apply only `selection ∩ visible` (hidden → `Hidden by filters`); `done` uses complete prompts not move-confirm.

## What Changes

**Multi-select UI + sequential bulk apply**
- From: Single-card detail/drag only; no checkboxes or bulk bar.
- To: Checkboxes on painted cards (`stopPropagation`); bulk bar on panel and page (`src/ui/bulkCardActions.ts`). Apply to visible selected ids; hidden selected listed as `Hidden by filters` without apply; bar shows `N selected (M hidden)` when needed. Sequential `applyAndSave` with failure list; mid-batch foreign reload continues remaining ids on latest document. Confirms: archive = one move-confirm; done = N complete prompts; blocked = one shared block prompt; delete = one confirm. Exact refuse messages: shared-summary `Cannot complete multiple cards with the same summary`; cycle `Cannot bulk-move cards that form a dependency cycle`; targets `review`/`running` refused before apply. Reassign: one project (or Clear) for all visible selected. Parent-first moves among selection.
- Reason: Queue 19 + living prompts + filter clarification.
- Impact: Non-breaking UI; `board-columns` control inventory updates.

**Dedicated `deleteCard` + event replace/`seq`**
- From: No delete; apply always concatenates event deltas.
- To: `deleteCard` is the 26th `BoardCommand` primitive (`APPLY_TYPES` 27→28). Removes the task from `board.tasks` (embedded `comments` and `runAttempts` go with it), strips survivor links/markers, promote-only recount, prunes journal by `cardId`/`parentId`/`childIds`, appends cascade moves, `renumberEventSeqs`. `applyBoardCommand(..., priorEvents)` required for this type; `outcome.events` is the **full** journal; service **replaces** (no concat). Chain throws `deleteCard is not allowed in command chains`. Running/open attempt → abandon without summary; omit session; no `sessions.stop`. Guest wire `{ id }` only. After success, guest unread cursor = `max(seq)` of returned events (or `0`). Wake: claim+stale iff ready-eligible or running count changed.
- Reason: Archived 08/09/16 obligations.
- Impact: Domain/store/service/tests; dual-surface rebuild.

## Capabilities

### New Capabilities
- `bulk-card-actions`: Selection UX, bar, visibility/filter scope, column matrix, ordering/cycle/partial-success, confirms, exact refuse messages, ProjectsState reassign, failure list, mid-batch continue rules.

### Modified Capabilities
- `board-service`: `APPLY_TYPES` twenty-eight; `deleteCard` wire; replace-events persist + response.
- `board-persistence`: Primitives twenty-five→twenty-six; prune/renumber; no `card.deleted`; chain forbids `deleteCard`.
- `board-dispatcher`: Wake predicate for `deleteCard` (ready-eligible / running count).
- `card-dependencies`: Delete vs unlink/D4; `parentIds` strip; promote-only recount.
- `run-history`: Delete abandons open attempt; enforce shared-summary refuse for bulk-done.
- `live-board`: Contiguous `seq` after prune; cursor advance uses returned full events.
- `card-assignee`: Bulk set/clear via existing commands + `ProjectsState`.
- `card-move`: Bulk archive/status reuse living gates; parent-first; cycle refuse.
- `card-editing`: Checkbox vs detail open; control inventory.
- `agent-board-tools`: Apply type count twenty-eight; no new agent delete tool.
- `board-columns`: Dual-surface bulk mounts; interactive control inventory.
- `block-unblock`: Bulk shared block prompt → sequential `blockCard`.
- `board-filters`: Apply scope `selection ∩ visible`; `Hidden by filters`.
- `review-handoff`: Bulk target `review` refused (detail owns review).
- `triage-orchestration`: Delete cleans `triageDecomposedChildIds` / `card.triage_decomposed.childIds`.
- `card-comments`: Delete removes the card’s comments with the task; no orphan comment rows remain on the board document.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/ui` (`bulkCardActions.ts`), panel CSS, tests; rebuild `panel/*`, `service/main.js`.
- Non-goals: batch wire; agent delete/bulk; bulk review/unblock/start; `sessions.stop` on delete; selection persistence; inventing limits/defaults; foreign dirty staging; push/PR/worktree.
