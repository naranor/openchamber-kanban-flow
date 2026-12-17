# review-handoff Specification

## Purpose

The board MUST support a durable review handoff from a running card to a reviewer and a parent-aware return for changes without treating review as a block.

## ADDED Requirements

### Requirement: Review handoff domain commands and lifecycle

The domain MUST expose `requestReview` and `returnFromReview`. `requestReview` MUST accept `{ id: string; summary: string; nowIso: string }` and validate, in order, card existence, `summary.trim() !== ''`, `columnId === 'running'`, and the direct open-parent gate. It MUST throw `Card not found: <id>`, `Review summary is required`, `Card must be in Running to request review`, or `Cannot move card to Review while direct parents are open: …` respectively. On success it MUST move the card to `review`, store `reviewSummary` verbatim, omit `reviewReturnReason`, preserve assignee fields, set `updatedAtIso` to `nowIso`, and return a non-mutating board result.

`returnFromReview` MUST accept `{ id: string; reason: string; nowIso: string }` and validate, in order, card existence, `reason.trim() !== ''`, and `columnId === 'review'`. It MUST throw `Card not found: <id>`, `Review return reason is required`, or `Card must be in Review to return for changes`. On success it MUST set `reviewReturnReason` verbatim, omit `reviewSummary`, preserve assignee, and move to `ready` when `openParentsOf` is empty or `todo` otherwise, with the destination evaluated at return time. It MUST NOT create, increment, or otherwise mutate a block-retry counter.

The field lifecycle MUST be:

| Command or path | `reviewSummary` | `reviewReturnReason` |
| --- | --- | --- |
| Successful `requestReview` | Set verbatim | Omitted |
| Successful `returnFromReview` | Omitted | Set verbatim |
| `moveCard` leaving `review` | Omitted | Preserved |
| Raw `moveCard` entering `review` | Not created | Preserved |
| `moveCard` among other columns | Preserved unless leaving `review` | Preserved |
| `completeCard` | Omitted | Preserved |
| Successful re-request | Replaced | Omitted |

#### Scenario: Request review requires a running card and closed parents

- **WHEN** a missing card, blank summary, non-running card, or running card with an open direct parent requests review
- **THEN** the exact validation errors are returned in that order and the board is unchanged

#### Scenario: Request review stores its own handoff field

- **WHEN** a running card with no open direct parent requests review with summary `"  Ready for review  "`
- **THEN** it moves to `review`, stores that exact summary, omits `reviewReturnReason`, preserves assignee fields, and updates `updatedAtIso`

#### Scenario: Return chooses its destination from current parents

- **WHEN** a review card returns with an open direct parent
- **THEN** it moves to `todo`
- **WHEN** all direct parents are closed at return time
- **THEN** it moves to `ready`
- **WHEN** a parent opens after request and before return
- **THEN** it moves to `todo`
- **WHEN** a parent closes after request and before return
- **THEN** it moves to `ready`

#### Scenario: Return stores reason without touching retry state

- **WHEN** a review card returns with reason `"  Fix the API contract  "`
- **THEN** it stores the reason verbatim, omits `reviewSummary`, preserves assignee fields, and creates no block-retry field or event

#### Scenario: Lifecycle replaces and clears fields exactly

- **WHEN** a returned card is requested for review again
- **THEN** the new `reviewSummary` replaces the old summary and `reviewReturnReason` is omitted
- **WHEN** a review card is moved by raw `moveCard` or completed
- **THEN** `reviewSummary` is omitted and `reviewReturnReason` remains unchanged

### Requirement: Review handoff events and event timeline

The event model MUST add `card.review_requested` with `{ kind, cardId, summary, timestamp }` and `card.review_returned` with `{ kind, cardId, reason, timestamp }`. Required strings MUST be non-blank after trimming and MUST be stored verbatim. Unknown keys MUST be stripped during parse and serialization. Both event kinds MUST be included by `eventsForCard` when `cardId` matches.

`requestReview` MUST emit `card.review_requested` followed by primary `card.moved`. `returnFromReview` MUST emit `card.review_returned` followed by primary `card.moved`. Neither command MUST emit child cascades because both transitions are open-to-open. The card event timeline MUST label them `Review requested: <summary>` and `Returned for changes: <reason>`.

#### Scenario: Review event order is stable

- **WHEN** request review or return for changes succeeds
- **THEN** the journal appends the review event first and the matching `card.moved` event second, in that order

#### Scenario: Review events survive parsing and timeline filtering

- **WHEN** a valid log contains either review event, including verbatim whitespace around its text
- **THEN** parsing preserves the text, serialization uses canonical keys, and `eventsForCard` returns the event in append order with the required label

### Requirement: Review controls and prompts on both surfaces

On panel and page, view mode MUST show `Request review` only for `running` cards and `Request changes` only for `review` cards. The controls MUST be in `section.card-review`, a sibling area after `section.card-session` and before dependencies when dependencies are present, with buttons inside `.card-review-row`. The detail body MUST render `.card-review-summary` when `reviewSummary` is set and `.card-review-return-reason` when `reviewReturnReason` is set, using verbatim text.

The request prompt MUST be `div.card-review-prompt` titled `Request review`, with textarea `.card-review-prompt-text`, Confirm, Cancel, and `.card-review-prompt-error`. The return prompt MUST use the same structure with title `Request changes`. Confirm MUST call the corresponding handler; Cancel MUST be a no-op. Blank input, domain errors, and apply failures MUST remain visible in the prompt; failed apply MUST retain the draft; Confirm MUST be disabled while in flight; closing the detail MUST cancel the prompt. No prompt path may call `focus()` or `scrollIntoView`.

Handlers MUST be `onRequestReview(cardId: string, summary: string): Promise<BoardState>` and `onReturnFromReview(cardId: string, reason: string): Promise<BoardState>`. Both MUST use the service `applyAndSave` queue and MUST send no guest clock or storage writes.

#### Scenario: Running card requests review from the detail panel

- **WHEN** a running card presses `Request review`, enters a summary, and confirms
- **THEN** one review prompt is shown, the handler applies `requestReview`, and the card displays the saved summary

#### Scenario: Review card requests changes

- **WHEN** a review card presses `Request changes`, enters a reason, and confirms
- **THEN** the handler applies `returnFromReview`, the prompt closes on success, and the card is in the parent-aware destination

#### Scenario: Prompt cancel and failure preserve state

- **WHEN** the user cancels either prompt
- **THEN** no apply occurs and the card remains unchanged
- **WHEN** validation or apply fails
- **THEN** the prompt remains open with the draft and error text

#### Scenario: Review text controls are excluded from generic controls

- **WHEN** a view-mode detail panel is inspected
- **THEN** review controls are confined to `section.card-review`, and base Edit, Close, and Move controls do not duplicate them

### Requirement: Review interception and raw move parity

Drag and `Move to` targeting `review` MUST be intercepted only when the current card is in `running`; they MUST open the same request-review prompt and MUST call `requestReview` after confirmation. A cancel MUST leave the card unchanged. Targeting `review` from any other source column MUST remain a raw `moveCard` operation subject to domain rules. Raw `POST /v1/apply` `moveCard` to `review` without a summary MUST remain allowed under the open-parent gate and MUST not create a summary.

#### Scenario: Running drag to review opens the review prompt

- **WHEN** a running card is dragged or selected with `Move to` and the target is `review`
- **THEN** no raw move is sent, the review prompt is shown, and confirmation calls `requestReview`

#### Scenario: Non-running raw move remains available

- **WHEN** a non-running card is moved to `review` by raw apply
- **THEN** the service applies `moveCard` under its normal review parent gate and leaves both review fields unset or preserved per lifecycle

### Requirement: Review acceptance matrix

The implementation MUST satisfy this acceptance matrix:

| Case | Required result |
| --- | --- |
| Open parent blocks request | Exact Review open-parent error; no write |
| Return with open parent | `todo` |
| Return with all parents closed | `ready` |
| Parent opens while card is in review | Return goes to `todo` |
| Parent closes while card is in review | Return goes to `ready` |
| Re-request after return | Replaces summary and clears reason |
| Event sequence | `review_requested`/`review_returned`, then `card.moved` |
| Retry state | No block-retry field is created or incremented |
| Complete with open parent | Existing Done gate remains enforced |
| Agent move to review | Plugin rejects and names `kanban_request_review` |

#### Scenario: Complete and request-review keep the parent gate

- **WHEN** a card has an open direct parent and either complete or request review is attempted
- **THEN** the existing exact gate for the selected operation rejects before any write

### Requirement: Review authorization and scope

The board MUST NOT require reviewer ACLs or roles. Any human guest UI user and any agent with the permitted tools MUST be able to request review or return for changes. This change MUST NOT add block/unblock behavior, a block-retry counter, run history, dispatcher behavior, new manifest capabilities, implicit defaults, or limits.

#### Scenario: No reviewer ACL is required

- **WHEN** a guest or authorized agent invokes either review command
- **THEN** authorization follows the existing open board access rules and no reviewer role is checked
