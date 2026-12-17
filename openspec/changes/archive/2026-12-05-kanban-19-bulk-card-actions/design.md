## Context

Slices 1–18 delivered columns through the board dispatcher. Humans still mutate cards one at a time. Queue §19 adds multi-select bulk actions and the first true card deletion with journal prune.

Living counts today (post-18): `APPLY_TYPES` length **27**, `BoardCommand` primitives **25**, plugin tools **12**, capabilities `['sessions','prompt','model']`, sole writer = host service, contiguous `BoardEvent.seq`, unread cursors on panel. Apply path always concatenates `[...target.events, ...outcome.events]`; `applyBoardCommand(board, command, priorEventCount = 0)` stamps append deltas only.

Constraints: no hardcodes / implicit defaults / unapproved limits; foreign dirty never staged; guests only via `host.serviceRequest` + `boardSlug`; `deleteCard` must not call `unlinkCardParent`; prune must renumber `seq` `1..n`.

## Goals / Non-Goals

**Goals:**
- Checkboxes + bulk bar on panel and page; sequential per-card apply with partial-success failure list `{ cardId, message }[]`.
- Dedicated `deleteCard` with full journal **replace** (sole prune path; other commands stay append-only), promote-only recount distinct from D4/`unlinkCardParent`, triage marker cleanup.
- Bulk status/archive/reassign/delete per locked matrix; living confirms/intercepts; exact refuse strings.
- `APPLY_TYPES` 27→28; `BoardCommand` primitives 25→26; wake predicate for delete; cursor uses returned full events.

**Non-Goals:**
- Batch wire protocol; agent delete/bulk tools; bulk review/unblock/start; `sessions.stop` on delete.
- Selection persistence; inventing selection-size limits; re-owning live reload; foreign dirty staging.

## Decisions

### 1. Apply / delete contract (sole replace carve-out)

`deleteCard` is the **only** command that returns a **full** journal and **replaces** persisted events. All other types remain append-only deltas concatenated by the service.

```ts
deleteCard(board, events, input: { id: string; nowIso: string }): BoardCommandResult
// .events === FULL journal after prune + cascade + renumber

applyBoardCommand(board, command, priorEventCount = 0, priorEvents?: readonly BoardEvent[]): BoardCommandResult
// deleteCard: require priorEvents; return deleteCard(board, priorEvents, input)
//             throw Error('deleteCard requires priorEvents') if missing
// else: existing finishCommand / stampEventSeqs(priorEventCount, drafts)

applyBoardCommandChain:
// any deleteCard → throw Error('deleteCard is not allowed in command chains')
```

Service `POST /v1/apply`:

```
if type === 'deleteCard':
  outcome = applyBoardCommand(board, cmd, target.events.length, target.events)
  nextEvents = outcome.events                    // REPLACE
else:
  outcome = applyBoardCommand(board, cmd, target.events.length)
  nextEvents = [...target.events, ...outcome.events]  // APPEND
```

Guest wire: `{ boardSlug, command: { type: 'deleteCard', input: { id } } }` — reject guest `nowIso`. Response `events` = persisted full array.

### 2. `deleteCard` algorithm vs D4 unlink

**Delete (this slice)** — full recount promote-only, even when the deleted parent was already closed:

1. Missing id → `Card not found: <id>`.
2. If running or open attempt: close open attempt `abandoned` (no `summary`); omit `assigneeSessionId`. No `sessions.stop`.
3. Remove task from `tasks` (embedded `comments` + `runAttempts` + card fields gone — satisfies queue §19 comments/attempts removal).
4. Survivors: strip id from `parentIds` and `triageDecomposedChildIds`; omit empty keys.
5. Promote-only: every remaining `todo` whose remaining parents are all closed → `ready`. **MUST NOT** demote. (Unlike D4/`unlinkCardParent`, which promotes only when the removed parent was open.)
6. Prune events: drop if `cardId === id`; drop linked/unlinked if `parentId === id`; patch `card.triage_decomposed.childIds` (drop event if empty).
7. Append cascade `card.moved` (`cascade: true`) for each promote, `next.tasks` order, `timestamp: nowIso`.
8. `renumberEventSeqs` → contiguous `1..n`.
9. Never call `unlinkCardParent`; no `card.deleted` kind.

Invariant: no remaining event references deleted id in `cardId` / `parentId` / `childIds`.

### 3. Bulk UI module

- New `src/ui/bulkCardActions.ts`: selection set, checkbox mount, bulk bar, topo/cycle helpers, failure list `{ cardId, message }[]`.
- `surfaceRenderer` mounts checkboxes in `paintCard` and bar above the board; thin glue.
- Checkbox: `stopPropagation` on click/keydown; does not open detail.
- Selection not persisted. On successful `deleteCard` for id **I**: remove **I** from selection (do not clear the whole set). Full clear: Clear control / board switch / dispose.
- At bulk-action start, freeze `targets = selection ∩ currently visible` and immediately add each selected-but-hidden id to the failure list with `Hidden by filters` (no apply). Bar shows `N selected (M hidden)` when `M > 0`. Mid-batch MUST NOT add newly visible selected ids to `targets`.
- Mid-batch: walk the frozen `targets` via `applyAndSave`; after each success call `renderer.renderBoard(outcome.board, handlers)` (or equivalent glue) so detail closes when card gone; on successful delete remove that id from selection; continue remaining frozen targets on latest document; missing → living `Card not found: <id>`.

### 4. Column matrix, confirms, ordering

Bulk status **reuses the same intercepts as living drag/detail** for the chosen target (complete/block prompts; no silent raw `moveCard` into `done`/`blocked`). Source `blocked` cards are not moved by generic bulk status — failure row `Unblock from card detail first` (bulk bar does not offer unblock). Leaving `running` only via allowed targets below (move closes open attempt as today for non-done/blocked).

| Target | Path |
|--------|------|
| `triage`/`todo`/`ready` | `moveCard`, parent-first |
| `archived` | one move-confirm → sequential `moveCard` |
| `done` | N complete prompts → sequential `completeCard`; if trimmed summary equals any summary already successfully applied earlier in this bulk-done batch → refuse **that** card with `Cannot complete multiple cards with the same summary` (earlier successes stay) |
| `blocked` | one shared block prompt (`blockType` + `reason`) → sequential `blockCard` |
| `review` | refuse whole action before apply: `Use card detail to request or move to review` |
| `running` | refuse whole action before apply: `Start and dispatcher own running` |

Delete: one confirm → sequential `deleteCard` in **`tasks` order** among visible selected.  
Reassign: one project → sequential `setCardAssignee` in **`tasks` order**; Clear → skip with `Already unassigned` (no apply) or `clearCardAssignee` in **`tasks` order**.

Move bulk: topo parents-before-children among visible selected; **ties = `board.tasks` array order**. Cycle → 0 applies; one failure row per visible selected id with `Cannot bulk-move cards that form a dependency cycle`. Open-parent gate → living message on that id, **continue** others.

### 5. Wake / live / inventory

```
readyEligible(board) = count of cards with columnId==='ready' && openParentsOf(board,id).length===0
runningCount(board) = count of cards with columnId==='running'
wakeModeAfterApply('deleteCard', before, after):
  claim+stale iff readyEligible(before)!==readyEligible(after) OR runningCount(before)!==runningCount(after)
  else neither
```

Panel after **each** successful own apply including `deleteCard`: set `cursor[slug] = max(seq)` of returned events (or `0` if empty), then recompute badge (living own-apply path; full replaced journal after delete).

Update `board-columns` / `card-editing` interactive control inventory for checkboxes + bulk-bar buttons. Manifest capabilities unchanged; rebuild panel + service.

### 6. Spec deltas

New: `bulk-card-actions`.  
Modify: `board-service`, `board-persistence` (append-only carve-out + primitives 25→26), `board-dispatcher`, `card-dependencies` (delete vs D4), `run-history`, `live-board`, `card-assignee`, `card-move`, `card-editing`, `card-comments`, `agent-board-tools`, `board-columns`, `block-unblock`, `board-filters`, `review-handoff`, `triage-orchestration`.

## Risks / Trade-offs

- [N sequential round-trips] → Accept; matches partial-success.
- [Orphan session after delete running] → Document; same class as dispatcher stale.
- [Foreign unread cursor after renumber] → Own-apply uses returned events; foreign drift until clear-on-open (accepted).
- [Checkbox vs card click] → `stopPropagation` + tests.
- [Chain misuse] → Exact throw + test.
- [Bulk skips unblock/review] → Explicit refuse; detail owns those paths.

## Migration Plan

No data migration. Deploy rebuilt `service/main.js` + panel bundles. Rollback: revert change; clients without delete still work; `deleteCard` fails on old service.

## Open Questions

None.
