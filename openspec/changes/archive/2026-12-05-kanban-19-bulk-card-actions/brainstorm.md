## Design Summary

Slice 19 (`kanban-19-bulk-card-actions`) adds **multi-select** on both panel and page plus a bulk action bar when at least one card is selected: **change status**, **archive**, **change project (assignee)**, and **delete**.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 19. Locked downstream obligations:

- **08**: dedicated `deleteCard` (never `unlinkCardParent` after parent removal); strip deleted id from surviving `parentIds`; **full** `todo→ready` recount in one atomic save (promote any `todo` child whose remaining parents are all closed, even if the deleted parent was already closed — deliberate difference from D4/`unlinkCardParent`); bulk status moves **parent-first** or report per-card open-parent gate errors.
- **09**: delete is a **dedicated pruning write** (not append-only concat): strip events where `event.cardId === deletedId`, and `card.linked` / `card.unlinked` where `cardId` or `parentId` equals `deletedId`; also clean triage `childIds` / `triageDecomposedChildIds`.
- **13**: bulk complete with one **shared** summary is rejected (exact message below); each `completeCard` keeps its own required `summary`. Multi-complete with **distinct** per-card summaries is allowed via sequential prompts.
- **16**: after prune (+ cascade appends), renumber contiguous `seq` `1..n` (`renumberEventSeqs`). After a successful `deleteCard` apply, guest sets the unread cursor for that `boardSlug` to `max(seq)` of the **returned full** events (or `0` if empty) — not a stale pre-prune max.
- **11–18**: sole writer = host service; guests send `boardSlug`-scoped `POST /v1/apply`; `ProjectsState` drives assignee options; no new manifest capabilities. `deleteCard` is domain + service apply only (no guest `saveBoard`).

**Intentional product clarifications beyond bare queue §19 wording:** (1) confirmations follow **living** UI — `done` → complete prompt/`completeCard`; `archived` → move confirm; `blocked` → block prompt (not obsolete queue §4 “three move-confirm columns”); (2) after filter changes, apply targets only `selection ∩ visible`; hidden selected ids are skipped with reason `Hidden by filters` and listed on the failure panel.

## Alternatives Considered

### Alternative A: Guest sequential per-card apply (chosen)

- **Approach**: Bulk bar walks selected ids and issues one `POST /v1/apply` per card through `applyAndSave`. Domain + wire add `deleteCard` with **full event-log replacement**. Status reuses living command paths per the column matrix.
- **Pros**: Natural partial success; reuses living prompts; multi-board `boardSlug` unchanged.
- **Cons**: N round-trips; mid-batch foreign `board-changed` can interleave (handled below).
- **Why it won**: Matches queue partial-success; keeps sole-writer primitives.

### Alternative B: Composite batch wire (`bulkApply`)

- **Approach**: One HTTP body with many card ops.
- **Pros**: One round-trip.
- **Cons**: New protocol; rollback temptation against queue.
- **Why not chosen**: Unnecessary given sequential apply.

### Alternative C: Fake delete via `unlinkCardParent` loops

- **Approach**: Unlink then drop card ad-hoc.
- **Cons**: Breaks slice-08 and prune/`seq` obligations.
- **Why not chosen**: Conflicts with locked archive notes.

## Agreed Approach

Alternative A. Domain exports `deleteCard(board, events, input) → { board, events }` (full journal). `applyBoardCommand` gains an optional `priorEvents: BoardEvent[]` argument used **only** by `deleteCard`: when `command.type === 'deleteCard'`, it requires `priorEvents`, returns that full journal as `outcome.events`, and does not use append-only `stampEventSeqs(priorLength,…)`. Service for `deleteCard` sets `nextEvents = outcome.events` (**replace**, never concat); all other types keep `[...target.events, ...outcome.events]`. `applyBoardCommandChain` MUST throw `Error('deleteCard is not allowed in command chains')` if any step is `deleteCard`. `APPLY_TYPES` length **28**. UI: `src/ui/bulkCardActions.ts`. No agent delete/bulk tool.

## Key Decisions

### Selection, filters, mid-batch reload, confirms

- Checkbox on each painted card (`visibleCardsInColumn`); `click`/`keydown` on the checkbox **stopPropagation** so detail does not open; card `role="button"` keyboard activation ignores the checkbox target.
- Selection = in-memory ids (not persisted). Survives filter changes until cleared.
- **Apply scope (MUST):** at bulk-action start freeze `targets = selection ∩ currently visible`. Hidden selected ids: **no** apply; each appears on the failure list with exact reason `Hidden by filters`. Bar MUST show `N selected (M hidden)` when `M > 0`. Mid-batch MUST NOT enlarge `targets` if filters later reveal other selected ids.
- **Mid-batch `board-changed`:** walk the frozen `targets` through `applyAndSave`. After each successful delete, drop that id from selection. After each success, `renderBoard` so detail/visibility update. Do not abort the whole batch solely because a foreign event arrived; continue remaining frozen targets against the latest document (missing id → living `Card not found: <id>`).
- Clear selection: successful delete of that id; Clear on the bar; surface dispose; board switch.
- **Bulk delete:** one confirm (count of visible targets) → sequential `deleteCard`.
- **Bulk archive:** one move-confirm → sequential `moveCard`→`archived`.
- **Bulk block:** one shared `blockType` + `reason` → sequential `blockCard` (slice-14 same-reason→triage per card).
- **Bulk done:** N sequential complete prompts. After each prompt, if the trimmed summary equals any summary already successfully applied earlier in **this** bulk-done batch, refuse **that** card before its `completeCard` apply with exact message `Cannot complete multiple cards with the same summary`; earlier successes in the batch are not rolled back.
- Both `panel` and `page`. Update `board-columns` interactive-control inventory for checkboxes + bulk-bar controls.

### Target-column matrix (bulk “change status”)

| Target | Multi-select? | Path |
|--------|---------------|------|
| `triage`, `todo`, `ready` | Yes | `moveCard`, parent-first |
| `archived` | Yes | `moveCard` + one batch move-confirm |
| `done` | Yes | Sequential per-card complete prompt + `completeCard` (never shared summary for N>1) |
| `blocked` | Yes | One shared block prompt → sequential `blockCard` |
| `review` | **No** | Refuse: `Use card detail to request or move to review` (keeps `requestReview` / review-handoff out of bulk) |
| `running` | **No** | Refuse: `Start and dispatcher own running` |

Leaving `running` via bulk is only possible by choosing an **allowed** target above (`todo`/`ready`/`triage`/`archived`/`done`/`blocked`) using that row’s path (`moveCard` closes open attempt as today for non-done/blocked; done/blocked use complete/block). Mixed selection is fine: each id uses the chosen target path independently; refused targets are whole-action refuses before any apply when the **picker target** is `review` or `running`.

### Bulk reassign

- One project pick → sequential `setCardAssignee` with that project for every **visible** selected id.
- Clear → sequential `clearCardAssignee` for each visible selected id that currently has an assignee; already-unassigned → per-id failure with living clear error or a no-op skip with reason `Already unassigned` (**Decision: skip with `Already unassigned`**, no apply).
- Open-attempt clear still rejected by domain (`Card has an open run attempt; leave running first`) → failure list.

### `deleteCard` domain + persist

**Signature:** `deleteCard(board, events, { id, nowIso }) → { board, events }` (returned `events` = full journal).

**Procedure (one service write):**

1. Unknown id → `Card not found: <id>`.
2. If `running` or open run attempt: close open attempt as `abandoned` with **no** `summary`; omit `assigneeSessionId` before removal. **Non-goal:** `sessions.stop`.
3. Remove task from `tasks`.
4. Survivors: drop `id` from `parentIds` and `triageDecomposedChildIds`; omit keys when empty.
5. **Promote only** `todo→ready` when all remaining parents are closed. **MUST NOT** demote.
6. **Prune** input events:
   - Drop if `'cardId' in e && e.cardId === id` (covers created/updated/moved/commented/assigned/…/run_*/blocked/… — every card-scoped kind).
   - Drop if `(kind === 'card.linked' || kind === 'card.unlinked') && parentId === id`.
   - For `card.triage_decomposed`: remove `id` from `childIds`; drop event if `childIds` empty.
7. Append cascade `card.moved` (`cascade: true`, `timestamp: nowIso`) for each promote, in `next.tasks` order.
8. `renumberEventSeqs` → `seq === index + 1`.
9. No `card.deleted` tombstone. Never `unlinkCardParent`. Never append-only `stampEventSeqs(priorLength, …)` alone.
10. **Invariant test:** after delete, no remaining event contains the deleted id in `cardId`, `parentId`, or `childIds`.

**Service:** `type: 'deleteCard'` → replace events; response body returns the full replaced `events`. Guest wire `{ boardSlug, command: { type: 'deleteCard', input: { id } } }`.

### Bulk ordering / cycles / partial success

- `moveCard` bulk: topological parents-before-children among visible selected; ties = `tasks` order.
- Selected subgraph cycle → preflight: **0** applies; failure list = one row per visible selected id, each with exact message `Cannot bulk-move cards that form a dependency cycle`.
- Open-parent gate failures: living message; continue others.
- Reassign/delete order: `tasks` order among visible selected.
- Failure list: `{ cardId, message }[]` on the bar; no selection-size limit.

### Dispatcher wake for `deleteCard`

Compare before/after snapshots:

- Let `readyEligible` = count of `ready` cards with `openParentsOf.length === 0`.
- Let `runningCount` = count of `running` cards.
- Enqueue `claim+stale` iff `readyEligible` or `runningCount` changed; else no pass.

Scenarios: delete inert `archived` no cascade → no wake; delete `running` → wake; delete open parent promoting children → wake.

### Spec / module touch list

New: `bulk-card-actions`. Modify: `board-service`, `board-persistence` (primitives **25→26**), `board-dispatcher`, `card-dependencies`, `run-history`, `live-board`, `card-assignee`, `card-move`, `card-editing`, `card-comments`, `agent-board-tools` (APPLY count 28), `board-columns`, `block-unblock`, `board-filters`, `review-handoff` (bulk refuse → review), `triage-orchestration` (marker/`childIds` cleanup).

### Non-goals

Batch wire; agent delete/bulk tools; bulk `requestReview`/`returnFromReview`/`unblockCard`/`startCardSession`; `sessions.stop` on delete; selection persistence; inventing limits/defaults; foreign dirty staging; push/PR/worktree.

## Open Questions

None.
