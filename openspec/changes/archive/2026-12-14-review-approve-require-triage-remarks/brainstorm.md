## Design Summary

Today a card in `review` cannot be approved: the only public exit is a raw move to `triage`, which needs no text, so a reviewer can bounce a card back without remarks. Also, `reviewSummary` carries the *worker's* last reply, although the owner defines it as the *reviewer's* report.

Agreed model (confirmed by the owner in chat):

- The agent that did the work is not the reviewer. When it finishes, the card goes to `review` automatically (`turn-finished` flow or `requestReview`).
- The worker's last reply is stored in a **new field `workReport`** (set by `requestReview`, shown to the reviewer, dropped when the card leaves `review`). The closed run attempt keeps the same text in `runAttempts[].summary` as today.
- `reviewSummary` is the **only reviewer field**: written when the reviewer moves the card out of Review, whatever the destination. `reviewReturnReason` is **removed**, together with `returnFromReview`, the `card.review_returned` event, and `kanban_return_from_review`.
- `blockReason` is never written by a reviewer; it is filled only when a card is moved to Blocked.
- Four reviewer exits from `review`:
  - **Done** — `approveReview`; summary optional for a human, mandatory for an agent (`kanban_approve_review`).
  - **Triage / To Do / Ready** — `rejectReview { id, columnId, reason }`; reason mandatory for everyone. If the board lets a card be dragged to Triage it lets it go to To Do and Ready too, under the usual placement rules (Ready only when the card has no unfinished direct children).
- Public/raw `moveCard` out of `review` to any of these four targets is rejected, so remarks cannot be bypassed through the API or `kanban_move`. `requestTriage` on a Review card is rejected for the same reason (it writes `blockReason`).
- UI on a Review card: buttons `Approve`, `Send to Triage`, `Send to To Do`, `Send to Ready`; drag and `Move to` onto those columns open the same prompts. Approve's note is optional, the others require remarks.
- Old data: the project is in development, nothing is migrated. A stored `reviewReturnReason` on a card is simply not picked up (the loader already ignores unknown task keys). Stored events of a removed kind (`card.review_returned`) must not crash loading: the event-log loader skips events whose `kind` is unknown and renumbers `seq` to stay contiguous. Malformed events of a known kind still reject.

## Alternatives Considered

### Alternative A: Reuse the Complete prompt for approve and keep `returnFromReview`
- **Approach**: Approve opens `card-complete-prompt` and calls `completeCard`; Request changes stays.
- **Pros**: No new commands.
- **Cons**: Summary required for humans; `completionSummary` mixes worker and reviewer meaning; two return-to-work paths with two fields (`reviewReturnReason`, `reviewSummary`).
- **Why not chosen**: Violates "optional for humans" and "one reviewer field".

### Alternative B: Keep `reviewSummary` as the worker report, add `approvalSummary`
- **Approach**: One new field for the reviewer.
- **Pros**: No semantic change to the stored field.
- **Cons**: Owner states `reviewSummary` IS the reviewer's report; the name would keep lying.
- **Why not chosen**: Contradicts the owner's definition.

### Alternative C: `workReport` + `approveReview` + `rejectReview`, remove `returnFromReview` (chosen)
- **Approach**: As in the Design Summary.
- **Pros**: Names match roles; every reviewer exit writes one field; fewer commands than before (two replace one but cover four targets); domain stays pure.
- **Cons**: Touches persistence, events, wire, tools, UI and ~10 specs; breaking for raw `moveCard` out of Review and for `returnFromReview` callers.
- **Why not chosen**: n/a, chosen.

## Agreed Approach

Alternative C. Domain commands `approveReview { id, summary?, nowIso }` and `rejectReview { id, columnId: 'triage' | 'todo' | 'ready', reason, nowIso }`; new events `card.review_approved` and `card.review_rejected`; wire types `approveReview` and `rejectReview` replacing `returnFromReview`; tools `kanban_approve_review` (summary required) and `kanban_reject_review` (`columnId`, `reason` required) replacing `kanban_return_from_review`; the review prompt shell gets actions `approve` and `reject` (with a target column).

## Key Decisions

- `workReport`: non-blank string when present, omitted otherwise, persisted like `reviewSummary`. `requestReview` input key stays `summary` (wire and tool unchanged); stored in `workReport` and in the closed attempt summary.
- `approveReview` validation order: card exists, `columnId === 'review'`, `summary` (when present) non-blank, timestamp, then the existing Done open-parent gate. Errors `Card not found: <id>`, `Card must be in Review to approve`, `Review approval summary must not be blank`, `Timestamp is required`, gate text unchanged. No `completionSummary` is written; no attempt rows are touched; children cascade as for any move into `done`.
- `rejectReview` validation order: card exists, `columnId === 'review'`, target in `triage|todo|ready`, `reason` non-blank, timestamp, then for `ready` the existing unfinished-children rule. Errors `Card not found: <id>`, `Card must be in Review to reject`, `Review can only be rejected to triage, todo, or ready`, `Review remarks are required`, `Timestamp is required`, `Cannot move card to Ready while direct children are not Done: …`. Result: card in target column, `reviewSummary = reason` verbatim, no `workReport`, no `blockedFromReview`; for target `triage` also no `triageSpecified` (the card requires triage again); `blockReason`, `blockType`, `blockRetryCount` are not written or cleared.
- Events: `card.review_approved { cardId, summary?, timestamp }` then `card.moved` then child cascades; `card.review_rejected { cardId, reason, timestamp }` then `card.moved` (no `card.triage_requested`). Labels `Review approved[: <summary>]`, `Review rejected: <reason>`.
- Raw guard: `moveCard` from `review` to `triage|todo|ready|done` throws `Use approveReview or rejectReview to leave Review`; `columnPlacementTargets` of a Review card lists those targets (Ready only without unfinished children) so surfaces can offer them.
- `requestTriage` on a Review card throws `Use rejectReview to send a card in Review to triage`.
- `blockCard` from review is unchanged except that it also drops `workReport` and `reviewSummary`.
- Event-log load: unknown `kind` skipped, remaining events renumbered; serialize stays strict.
- Auto `turn-finished` still applies `requestReview`; its effect is now `workReport`.
- No limits, no implicit defaults (the prompt target comes from the button or drop target, never a default).

## Open Questions

- Approved cards have no `completionSummary`, so child context (`parents[].completionSummary`, `lastCompletedRun`) shows nothing for them unless the run attempt supplies it. Confirm this is acceptable.
- The `board-service` apply-type count text in the living spec (`twenty-five`) already differs from the code; this change edits the sentence but does not audit the count.
