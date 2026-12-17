# review-handoff Specification

## MODIFIED Requirements

### Requirement: Review handoff domain commands and lifecycle

The domain MUST expose `requestReview` and `returnFromReview`. `requestReview` MUST accept `{ id: string; summary: string; nowIso: string }` and validate, in order, card existence, `summary.trim() !== ''`, `columnId === 'running'`, and the direct open-parent gate. It MUST throw `Card not found: <id>`, `Review summary is required`, `Card must be in Running to request review`, or `Cannot move card to Review while direct parents are open: …` respectively. On success it MUST move the card to `review`, store `reviewSummary` verbatim, omit `reviewReturnReason`, preserve assignee fields, set `updatedAtIso` to `nowIso`, close any open run attempt as `abandoned` with `summary` equal to the review summary verbatim and `endedAtIso: nowIso` per `run-history`, and return a non-mutating board result. When no open attempt exists, it MUST NOT append a synthetic attempt row.

`returnFromReview` MUST accept `{ id: string; reason: string; nowIso: string }` and validate, in order, card existence, `reason.trim() !== ''`, and `columnId === 'review'`. It MUST throw `Card not found: <id>`, `Review return reason is required`, or `Card must be in Review to return for changes`. On success it MUST set `reviewReturnReason` verbatim, omit `reviewSummary`, preserve assignee, preserve `runAttempts` verbatim, preserve any `blockReason` and `blockRetryCount` unchanged, and move to `ready` when `openParentsOf` is empty or `todo` otherwise, with the destination evaluated at return time. It MUST NOT create, increment, or reset a block-retry counter.

Typed `blockCard` leaving `review` MUST omit `reviewSummary` on the resulting card (same as `moveCard` leaving `review`) and MUST preserve `reviewReturnReason`. Typed `unblockCard` into `review` MUST NOT restore `reviewSummary`; the card MAY sit in `review` without `reviewSummary`, matching plain `moveCard` into `review` from a non-running column.

The field lifecycle MUST be:

| Command or path | `reviewSummary` | `reviewReturnReason` |
| --- | --- | --- |
| Successful `requestReview` | Set verbatim | Omitted |
| Successful `returnFromReview` | Omitted | Set verbatim |
| Typed `blockCard` from `review` | Omitted | Preserved |
| Typed `unblockCard` to `review` | Not restored | Preserved |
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

#### Scenario: Lifecycle replaces and clears fields exactly

- **WHEN** a returned card is requested for review again
- **THEN** the new `reviewSummary` replaces the old summary and `reviewReturnReason` is omitted
- **WHEN** a review card is moved by raw `moveCard` or completed
- **THEN** `reviewSummary` is omitted and `reviewReturnReason` remains unchanged

#### Scenario: Block from review omits reviewSummary

- **WHEN** a card in `review` with `reviewSummary: "Ship it"` receives successful typed `blockCard`
- **THEN** the resulting card omits `reviewSummary` and preserves `reviewReturnReason` if it was set

#### Scenario: Unblock to review does not restore reviewSummary

- **WHEN** a card blocked from `review` with closed parents is unblocked
- **THEN** the card is in `review` without `reviewSummary` key

#### Scenario: Return stores reason without touching retry state

- **WHEN** a review card with `blockRetryCount: 2` returns with a non-blank reason
- **THEN** `blockRetryCount` remains `2` and no block field is incremented

---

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
| Retry state | `returnFromReview` does not create, increment, or reset `blockRetryCount` |
| Block from review | Omits `reviewSummary`; preserves `reviewReturnReason` |
| Unblock to review | Does not restore `reviewSummary` |
| Complete with open parent | Existing Done gate remains enforced |
| Agent move to review | Plugin rejects and names `kanban_request_review` |

#### Scenario: Complete and request-review keep the parent gate

- **WHEN** a card has an open direct parent and either complete or request review is attempted
- **THEN** the existing exact gate for the selected operation rejects before any write

#### Scenario: Return matrix row preserves block counter

- **WHEN** the matrix row “Retry state” is exercised with a review card carrying `blockRetryCount: 1`
- **THEN** after successful return the card still has `blockRetryCount: 1`