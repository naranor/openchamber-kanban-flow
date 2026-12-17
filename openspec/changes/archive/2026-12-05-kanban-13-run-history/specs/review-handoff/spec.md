# review-handoff Specification

## MODIFIED Requirements

### Requirement: Review handoff domain commands and lifecycle

The domain MUST expose `requestReview` and `returnFromReview`. `requestReview` MUST accept `{ id: string; summary: string; nowIso: string }` and validate, in order, card existence, `summary.trim() !== ''`, `columnId === 'running'`, and the direct open-parent gate. It MUST throw `Card not found: <id>`, `Review summary is required`, `Card must be in Running to request review`, or `Cannot move card to Review while direct parents are open: …` respectively. On success it MUST move the card to `review`, store `reviewSummary` verbatim, omit `reviewReturnReason`, preserve assignee fields, set `updatedAtIso` to `nowIso`, close any open run attempt as `abandoned` with `summary` equal to the review summary verbatim and `endedAtIso: nowIso` per `run-history`, and return a non-mutating board result. When no open attempt exists, it MUST NOT append a synthetic attempt row.

`returnFromReview` MUST accept `{ id: string; reason: string; nowIso: string }` and validate, in order, card existence, `reason.trim() !== ''`, and `columnId === 'review'`. It MUST throw `Card not found: <id>`, `Review return reason is required`, or `Card must be in Review to return for changes`. On success it MUST set `reviewReturnReason` verbatim, omit `reviewSummary`, preserve assignee, preserve `runAttempts` verbatim, and move to `ready` when `openParentsOf` is empty or `todo` otherwise, with the destination evaluated at return time. It MUST NOT create, increment, or otherwise mutate a block-retry counter.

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

#### Scenario: Request review closes open attempt as abandoned with review summary

- **WHEN** a running card with an open run attempt requests review with summary `"  Ready for review  "`
- **THEN** the open attempt closes with `outcome: 'abandoned'` and `summary: "  Ready for review  "`, the card moves to `review` with `reviewSummary` set to that text, and `reviewReturnReason` is omitted

#### Scenario: Request review requires a running card and closed parents

- **WHEN** a missing card, blank summary, non-running card, or running card with an open direct parent requests review
- **THEN** the exact validation errors are returned in that order and the board is unchanged

#### Scenario: Request review stores its own handoff field

- **WHEN** a running card with no open direct parent and no open run attempt requests review with summary `"  Ready for review  "`
- **THEN** it moves to `review`, stores that exact summary, omits `reviewReturnReason`, preserves assignee fields and unchanged `runAttempts`, and updates `updatedAtIso`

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
- **THEN** it stores the reason verbatim, omits `reviewSummary`, preserves assignee fields and `runAttempts`, and creates no block-retry field or event

#### Scenario: Lifecycle replaces and clears fields exactly

- **WHEN** a returned card is requested for review again
- **THEN** the new `reviewSummary` replaces the old summary and `reviewReturnReason` is omitted
- **WHEN** a review card is moved by raw `moveCard` or completed
- **THEN** `reviewSummary` is omitted and `reviewReturnReason` remains unchanged

### Requirement: Review handoff events and event timeline

The event model MUST keep `card.review_requested` with `{ kind, cardId, summary, timestamp }` and `card.review_returned` with `{ kind, cardId, reason, timestamp }`. Required strings MUST be non-blank after trimming and MUST be stored verbatim. Unknown keys MUST be stripped during parse and serialization. Both event kinds MUST be included by `eventsForCard` when `cardId` matches.

`requestReview` MUST emit `card.run_ended` first when an open run attempt was closed on that command, then `card.review_requested`, then primary `card.moved`. When no open attempt was closed, it MUST emit `card.review_requested` then primary `card.moved` only. `returnFromReview` MUST emit `card.review_returned` followed by primary `card.moved` (no `card.run_ended`). Neither command MUST emit child cascades because both transitions are open-to-open. The card event timeline MUST label them `Review requested: <summary>` and `Returned for changes: <reason>`.

#### Scenario: Review event order is stable

- **WHEN** return for changes succeeds
- **THEN** the journal appends `card.review_returned` first and the matching `card.moved` event second, in that order

#### Scenario: Review event order includes run_ended when attempt closed

- **WHEN** request review succeeds on a running card that had an open attempt
- **THEN** the journal appends `card.run_ended`, then `card.review_requested`, then `card.moved`, in that order

#### Scenario: Request review without open attempt emits no run_ended

- **WHEN** request review succeeds on a running card with no open attempt
- **THEN** the journal appends `card.review_requested` then `card.moved` with no `card.run_ended`

#### Scenario: Return event order unchanged

- **WHEN** return from review succeeds
- **THEN** the journal appends `card.review_returned` then `card.moved` with no `card.run_ended` between them

#### Scenario: Review events survive parsing and timeline filtering

- **WHEN** a valid log contains either review event, including verbatim whitespace around its text
- **THEN** parsing preserves the text, serialization uses canonical keys, and `eventsForCard` returns the event in append order with the required label