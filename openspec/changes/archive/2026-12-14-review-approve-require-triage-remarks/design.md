## Context

Review exits today: `returnFromReview` (reason required, destination `ready`/`todo` by parents, writes `reviewReturnReason`), `blockCard`, and public `moveCard` to `triage` (placement allows only `triage` from `review`, no text). There is no path to `done`: `assertColumnPlacement` throws `Card requires review`. `reviewSummary` is written only by `requestReview` (worker handoff) and cleared in `moveCardInternal` when the target is not `review`. `requestTriage` writes `blockReason`, which the owner reserves for cards moved to Blocked. The event-log loader throws on an unknown event kind (`parseBoardEventDraft` default branch). The review prompt shell (`ReviewState`, `div.card-review-prompt`, `submitReview`) already supports a textarea, busy state, errors, and cancel.

## Goals / Non-Goals

**Goals:**
- Approve a Review card to Done; summary optional for humans, mandatory for agents.
- Every other reviewer exit (Triage, To Do, Ready) requires remarks; remarks go only to `reviewSummary`.
- Store the worker's reply in `workReport`; remove `reviewReturnReason`, `returnFromReview`, `card.review_returned`.
- Loading must survive removed event kinds.

**Non-Goals:**
- Reviewer roles / ACLs.
- Migrating stored data (project is in development).
- Making the board state (cards, catalog, document JSON) load without errors on damaged data. Owner decision: separate change; only the event log is made non-failing here.
- Changing block/unblock, dispatcher, or session-events transport. `completeCard` changes only by refusing a Review card.
- Writing `completionSummary` on approve (children read the kept `workReport` instead).
- Any new limit or default.

## Decisions

1. **New field `workReport`, repurposed `reviewSummary`.** `requestReview` writes `workReport = input.summary` and still closes the attempt with the same summary. `reviewSummary` is no longer written by `requestReview`. Alternative (new field only for the reviewer) rejected: contradicts the owner's definition.

2. **`approveReview` is its own command**, not `completeCard`. It uses `moveCardInternal(board, {id, columnId: 'done', nowIso}, false, { skipLeaveRunningRunClose: true })`, which already applies the open-parent gate for `done` and the closed-column child cascade; afterwards it sets `reviewSummary` when given. `completionSummary` is not written.

3. **`rejectReview { id, columnId, reason, nowIso }` replaces `returnFromReview`.** One command for the three non-Done exits; the reviewer picks the column. It calls `moveCardInternal(..., { skipLeaveRunningRunClose: true, enforcePlacement: false })` after its own validation (target set, remarks, and for `ready` the unfinished-children rule via the existing `unfinishedDirectChildren` / `readyChildrenMessage`), then writes `reviewSummary`, drops `blockedFromReview`, and for `triage` drops `triageSpecified`. It never touches `blockReason`, `blockType`, `blockRetryCount`. Alternative (extend `requestTriage`) rejected: it writes `blockReason`.

4. **`moveCardInternal` clears `reviewSummary`** when the target is not `review`, and **clears `workReport`** when the target is not `review`, `done`, or `archived`, so an approved card keeps its `workReport` for dependents (owner decision: no copy into `completionSummary`; children read `workReport` directly). The service `parents` entries and `kanban_show` expose a done/archived parent's `workReport`. Alternative (copy into `completionSummary`, or the reviewer text) rejected by the owner. `approveReview` / `rejectReview` set `reviewSummary` after the move (the same pattern `returnFromReview` used for its reason).

5. **Raw exit guard.** `placementColumnIds` for `review` returns `['triage','todo','ready','done']` filtered so `ready` is absent when `unfinishedDirectChildren` is non-empty; `moveCardInternal` (enforcePlacement path) throws `Use approveReview or rejectReview to leave Review` for a `review` card and those four targets, before the generic placement error. `requestTriage` throws a redirect error for a Review card.

6. **Removal of `reviewReturnReason`.** The field and its helpers (`withoutReviewReturnReason`) are removed from the domain, parse, validate, and serialize paths. Task parsing already builds the card from known keys, so a stored key is simply not picked up.

7. **Events.** `card.review_approved { cardId, summary?, timestamp }` then `card.moved` then `cascadeDirectChildren`; `card.review_rejected { cardId, reason, timestamp }` then `card.moved`. `card.review_returned` is deleted from the union, parser, serializer, `eventsForCard`, and the timeline.

8. **Tolerant event-log loading.** A single exported `BOARD_EVENT_KINDS` list typed `as const satisfies readonly BoardEvent['kind'][]` with a compile-time exhaustiveness check. `deserializeEventLog` never throws (owner order: nothing may fail, every card operation must run): a value that is not a record with an `events` array loads as empty; every entry that is not an object, has an unknown kind, or has malformed fields is skipped; the remainder is always renumbered `1..n` with `renumberEventSeqs`, ignoring stored `seq`. The catalog loader behaves the same. `serializeEventLog` stays strict because it only receives domain-built events. Cost: a damaged record is dropped for good on the next save (the log is history, board state lives in its own key). Alternative (keep a legacy `review_returned` parser) rejected by the owner: no dual path.

9. **Wire and tools.** `approveReview` (keys `id`, optional `summary`) and `rejectReview` (keys exactly `id`, `columnId`, `reason`) replace `returnFromReview` in `APPLY_TYPES`, `toCommand`, and wire validation. `kanban_approve_review` (summary required) and `kanban_reject_review` (`columnId` enum, `reason` required) replace `kanban_return_from_review`. `kanban_move` from `review` to a guarded target answers with the tool to use.

10. **UI.** `ReviewState.action` becomes `'request' | 'approve' | 'reject'` with `targetColumnId` for `reject`. Buttons: `Approve`, `Send to Triage`, `Send to To Do`, `Send to Ready` (the last only when `columnPlacementTargets` lists `ready`). The target comes from the button or drop target; there is no default. Approve: textarea `Approval note (optional)`. Reject: textarea `Remarks (required)`, blank → `Review remarks are required`. Request-review label becomes `Work report (required)`. `requestMove` intercepts `review → done|triage|todo|ready`.

11. **Living specs sweep.** Requirements in `board-service`, `board-persistence`, `card-dependencies`, `block-unblock`, `agent-board-tools`, `board-dispatcher`, `board-columns`, `run-history`, and `card-editing` mention only stale names inside very long requirements; they are updated by direct text edit at finalize rather than by copying each requirement into a MODIFIED block. `review-handoff` and `session-turn-review` use deltas because their requirements change meaning.

12. **Session events.** `turn-finished` still applies `requestReview`; its visible effect is `workReport`. No source change in `sessionEvents.ts`.

## Risks / Trade-offs

- [Breaking raw `moveCard` out of Review and removal of `returnFromReview` / `kanban_return_from_review`] → Error text names the replacement; project is in development, test stand only.
- [Test stand boards with `card.review_returned` events] → Loader skips them; `seq` is renumbered.
- [Approved cards lack `completionSummary`, so child context would show no completion text] → Owner decision: `workReport` stays on the card in `done`/`archived` and the parents view exposes it; nothing is copied.
- [`completeCard` accepted a Review card and bypassed the verdict] → Owner decision: `completeCard` throws `Use approveReview to leave Review` for a card in `review`; `approveReview` is the only way to Done from Review.
- [Renumbering `seq` after skipping changes numbers seen by the live-board badge once] → Only on a log that contained removed kinds.
- [Reject prompt shares the review shell] → Two new action values with their own label/validation; request path keeps its tests.

## Open Questions
