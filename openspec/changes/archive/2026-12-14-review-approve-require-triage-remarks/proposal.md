## Why

A card in Review cannot be approved: the only public exit is a raw move to Triage, and that move needs no text, so a reviewer can bounce a card with no remarks. `reviewSummary` also holds the worker's last reply although it is meant to be the reviewer's report. The board needs an approve path to Done, mandatory remarks for every other exit, and separate storage for the worker's report.

## What Changes

**Reviewer exits from Review**
- From: Review has no path to Done; `review → triage` is a raw move without text; `returnFromReview` sends a card to Ready or To Do with `reviewReturnReason`.
- To: `approveReview` moves `review → done` (summary optional for humans, mandatory for agents); `rejectReview` moves `review → triage | todo | ready` with mandatory remarks; both write only `reviewSummary`; `returnFromReview`, `reviewReturnReason`, `card.review_returned`, and `kanban_return_from_review` are removed; `requestTriage` is refused for a Review card; raw `moveCard` out of Review is rejected. `blockReason` is never written by a reviewer.
- Reason: Reviewer must be able to confirm, and remarks must exist whenever work is sent back.
- Impact: breaking for raw `moveCard` out of Review and for `returnFromReview` callers.

**Worker report vs reviewer report**
- From: `reviewSummary` = worker's reply (set by `requestReview` and the auto `turn-finished` flow).
- To: new `workReport` = worker's reply; `reviewSummary` = reviewer's confirmation or remarks.
- Impact: stored shape gains `workReport`; a stored `reviewReturnReason` is ignored on load.

**Event log loading**
- From: an unknown event kind, a malformed event, or a broken `seq` in storage throws and blocks loading and every save.
- To: the loader never throws; unreadable entries are skipped and `seq` is renumbered `1..n`.
- Reason: removed `card.review_returned` must not make stored boards unreadable, and a damaged log must never block card operations.

**Surfaces**
- Review card shows `Approve`, `Send to Triage`, `Send to To Do`, `Send to Ready`; drag and `Move to` onto those columns open the matching prompt.
- Wire types `approveReview` / `rejectReview` replace `returnFromReview`; tools `kanban_approve_review` / `kanban_reject_review` replace `kanban_return_from_review`; events `card.review_approved` / `card.review_rejected`.

## Capabilities

### New Capabilities
- `review-approval`: reviewer verdict on a Review card — `approveReview`, `rejectReview` to triage/todo/ready, `workReport` vs `reviewSummary`, removal of `reviewReturnReason`, events, wire, tools, prompts, raw-move ban.
- `event-log-loading`: event-log load that never fails: unreadable entries are skipped, `seq` renumbered.

### Modified Capabilities
- `review-handoff`: request-review lifecycle now stores `workReport`; return-for-changes requirements are removed; review prompt requirements adjusted.
- `session-turn-review`: the auto-review reply is stored in `workReport`.

## Impact

- Domain: `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`.
- Store: `src/store/boardRepository.ts` (`workReport`, drop `reviewReturnReason`, new events, tolerant loader).
- Service: `src/service/app.ts` (wire types, card show JSON).
- Plugin: `src/plugin/index.ts` (tools, move redirects, show text).
- UI: `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, `src/ui/cardEvents.ts`.
- Living specs outside the deltas that mention `returnFromReview`, `reviewReturnReason`, or `kanban_return_from_review` (`board-service`, `board-dispatcher`, `board-columns`, `card-dependencies`, `board-persistence`, `block-unblock`, `agent-board-tools`, `run-history`, `card-editing`) are swept by direct text edit at finalize, because their affected requirements are very long and only contain stale names.
- Rebuilt bundles: `panel/*.js`, `service/main.js`, `plugin/index.js`.
