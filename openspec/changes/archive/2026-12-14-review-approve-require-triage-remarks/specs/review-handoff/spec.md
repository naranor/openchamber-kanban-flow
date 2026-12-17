## ADDED Requirements

### Requirement: Request review command and work report lifecycle

The domain MUST expose `requestReview` accepting `{ id: string; summary: string; nowIso: string }` and validate, in order, card existence, `summary.trim() !== ''`, `columnId === 'running'`, and the direct open-parent gate. It MUST throw `Card not found: <id>`, `Review summary is required`, `Card must be in Running to request review`, or `Cannot move card to Review while direct parents are open: …` respectively. On success it MUST move the card to `review`, store the worker's report in `workReport` verbatim (equal to `summary`), MUST NOT write `reviewSummary`, preserve assignee fields, set `updatedAtIso` to `nowIso`, close any open run attempt as `abandoned` with `summary` equal to the same text verbatim and `endedAtIso: nowIso` per `run-history`, and return a non-mutating board result. When no open attempt exists, it MUST NOT append a synthetic attempt row.

`workReport` is the worker's last reply and is written only by `requestReview`. `reviewSummary` is the reviewer's report and is written only by `approveReview` and `rejectReview` per `review-approval`; a reviewer never writes `blockReason`. Typed `blockCard` leaving `review` MUST omit `workReport` and `reviewSummary`. Typed `unblockCard` into `review` MUST NOT restore either field; the card MAY sit in `review` without them, matching plain `moveCard` into `review` from a non-running column.

The field lifecycle MUST be:

| Command or path | `workReport` | `reviewSummary` |
| --- | --- | --- |
| Successful `requestReview` | Set verbatim | Not written |
| Successful `approveReview` | Omitted | Set verbatim when a summary is given |
| Successful `rejectReview` | Omitted | Set verbatim |
| Typed `blockCard` from `review` | Omitted | Omitted |
| Typed `unblockCard` to `review` | Not restored | Not restored |
| Raw `moveCard` entering `review` | Not created | Not created |
| `moveCard` among other columns | Preserved unless leaving `review` | Preserved unless leaving `review` |
| `completeCard` | Omitted | Omitted |
| Successful re-request | Replaced | Not written |

#### Scenario: Request review closes the open attempt and stores the work report

- **WHEN** a running card with an open run attempt requests review with summary `"  Ready for review  "`
- **THEN** the open attempt closes with `outcome: 'abandoned'` and `summary: "  Ready for review  "`, the card moves to `review` with `workReport` set to that text, and `reviewSummary` is absent

#### Scenario: Request review requires a running card and closed parents

- **WHEN** a missing card, blank summary, non-running card, or running card with an open direct parent requests review
- **THEN** the exact validation errors are returned in that order and the board is unchanged

#### Scenario: Request review without an open attempt

- **WHEN** a running card with no open direct parent and no open run attempt requests review with summary `"  Ready for review  "`
- **THEN** it moves to `review`, stores that exact summary in `workReport`, preserves assignee fields and unchanged `runAttempts`, and updates `updatedAtIso`

#### Scenario: Re-request replaces the work report

- **WHEN** a card that left `review` and returned to `running` requests review again
- **THEN** the new `workReport` replaces any old one

#### Scenario: Block from review omits both report fields

- **WHEN** a card in `review` with `workReport: "Ship it"` and `reviewSummary: "Looks fine"` receives successful typed `blockCard`
- **THEN** the resulting card omits `workReport` and `reviewSummary`

#### Scenario: Unblock to review does not restore report fields

- **WHEN** a card blocked from `review` with closed parents is unblocked
- **THEN** the card is in `review` without `workReport` and without `reviewSummary` keys

### Requirement: Request review event and timeline label

The event model MUST keep `card.review_requested` with `{ kind, cardId, summary, timestamp }`; required strings MUST be non-blank after trimming and stored verbatim, unknown keys MUST be stripped during parse and serialization, and `eventsForCard` MUST include it when `cardId` matches. `requestReview` MUST emit `card.run_ended` first when an open run attempt was closed on that command, then `card.review_requested`, then primary `card.moved`; when no open attempt was closed, it MUST emit `card.review_requested` then primary `card.moved` only, and no child cascades. The card event timeline MUST label it `Review requested: <summary>`.

#### Scenario: Review event order includes run_ended when attempt closed

- **WHEN** request review succeeds on a running card that had an open attempt
- **THEN** the journal appends `card.run_ended`, then `card.review_requested`, then `card.moved`, in that order

#### Scenario: Request review without open attempt emits no run_ended

- **WHEN** request review succeeds on a running card with no open attempt
- **THEN** the journal appends `card.review_requested` then `card.moved` with no `card.run_ended`

#### Scenario: Review requested event survives parsing and timeline filtering

- **WHEN** a valid log contains `card.review_requested`, including verbatim whitespace around its text
- **THEN** parsing preserves the text, serialization uses canonical keys, and `eventsForCard` returns the event in append order with the label `Review requested: <summary>`

### Requirement: Request review control and prompt

On panel and page, view mode MUST show `Request review` only for `running` cards, in `section.card-review`, a sibling area after `section.card-session` and before dependencies when dependencies are present, with buttons inside `.card-review-row`. For `review` cards the same section carries the reviewer controls defined in `review-approval`. The detail body MUST render `.card-review-work-report` when `workReport` is set and `.card-review-summary` when `reviewSummary` is set, using verbatim text.

The request prompt MUST be `div.card-review-prompt` titled `Request review`, with textarea `.card-review-prompt-text`, Confirm, Cancel, and `.card-review-prompt-error`. Confirm MUST call `onRequestReview(cardId: string, summary: string): Promise<BoardState>`; Cancel MUST be a no-op. Blank input, domain errors, and apply failures MUST remain visible in the prompt; failed apply MUST retain the draft; Confirm MUST be disabled while in flight; closing the detail MUST cancel the prompt. The handler MUST use the service `applyAndSave` queue and MUST send no guest clock or storage writes. No prompt path may call `focus()` or `scrollIntoView`.

#### Scenario: Running card requests review from the detail panel

- **WHEN** a running card presses `Request review`, enters a work report, and confirms
- **THEN** one review prompt is shown, the handler applies `requestReview`, and the card displays the saved text in `.card-review-work-report`

#### Scenario: Prompt cancel and failure preserve state

- **WHEN** the user cancels the request prompt
- **THEN** no apply occurs and the card remains unchanged
- **WHEN** validation or apply fails
- **THEN** the prompt remains open with the draft and error text

#### Scenario: Review text controls are excluded from generic controls

- **WHEN** a view-mode detail panel is inspected
- **THEN** review controls are confined to `section.card-review`, and base Edit, Close, and Move controls do not duplicate them

### Requirement: Work report textarea has a visible required label

The request-review textarea MUST have a visible label whose text includes `Work report` and `required`. A placeholder or `aria-label` alone MUST NOT satisfy the visible label. Confirm and Cancel command routing MUST stay unchanged.

#### Scenario: Request review shows Work report

- **WHEN** a running card opens Request review
- **THEN** the textarea has a visible label that includes `Work report` and `required`

### Requirement: Request review acceptance matrix

The implementation MUST satisfy this acceptance matrix:

| Case | Required result |
| --- | --- |
| Open parent blocks request | Exact Review open-parent error; no write |
| Re-request | Replaces `workReport` |
| Event sequence | `review_requested`, then `card.moved` |
| Block from review | Omits `workReport` and `reviewSummary` |
| Unblock to review | Does not restore `workReport` or `reviewSummary` |
| Complete with open parent | Existing Done gate remains enforced |
| Agent move to review | Plugin rejects and names `kanban_request_review` |

#### Scenario: Complete and request-review keep the parent gate

- **WHEN** a card has an open direct parent and either complete or request review is attempted
- **THEN** the existing exact gate for the selected operation rejects before any write

## MODIFIED Requirements

### Requirement: Review authorization and scope

The board MUST NOT require reviewer ACLs or roles. Any human guest UI user and any agent with the permitted tools MUST be able to request review, approve a review card, or reject it. This change MUST NOT add block/unblock behavior, a block-retry counter, run history, dispatcher behavior, new manifest capabilities, implicit defaults, or limits.

#### Scenario: No reviewer ACL is required

- **WHEN** a guest or authorized agent invokes any review command
- **THEN** authorization follows the existing open board access rules and no reviewer role is checked

### Requirement: Review commands use boardSlug

`requestReview`, `approveReview`, and `rejectReview` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Review prompts MUST operate on that board’s card only.

#### Scenario: Request review sends boardSlug

- **WHEN** the user requests review on a running card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card moves to `review`

### Requirement: Bulk status refuses review target

When bulk change status picker target is `review`, the surface MUST refuse the whole action before any apply with exact message `Use card detail to request or move to review`. Bulk flows MUST NOT invoke `requestReview`, `approveReview`, `rejectReview`, or review-handoff moves for multi-select.

#### Scenario: Review picker zero applies

- **WHEN** the user selects bulk change status and chooses `review`
- **THEN** zero card applies run and the bar shows `Use card detail to request or move to review`

### Requirement: Review prompt mounts in chrome dialog

Request review, Approve, and reject prompts (`div.card-review-prompt` with textarea, Confirm, Cancel, error) MUST mount inside `dialog.board-chrome-dialog` per `surface-form-chrome` and MUST NOT mount inside `section.card-detail`. `section.card-review` trigger buttons remain in detail Work grouping. Closing detail MUST still cancel the prompt. No prompt path may call `focus()` or `scrollIntoView`.

#### Scenario: Request review opens dialog

- **WHEN** a running card presses Request review
- **THEN** `div.card-review-prompt` appears inside an open chrome dialog with primary Confirm

## REMOVED Requirements

### Requirement: Review handoff domain commands and lifecycle

**Reason**: Replaced by `Request review command and work report lifecycle` in this capability; `returnFromReview` and `reviewReturnReason` no longer exist, and reviewer exits live in `review-approval`.

**Migration**: Use `requestReview` (stores `workReport`), `approveReview`, and `rejectReview` with a target column. Stored `reviewReturnReason` is ignored on load.

### Requirement: Review handoff events and event timeline

**Reason**: Replaced by `Request review event and timeline label`; `card.review_returned` is removed and reviewer events are defined in `review-approval`.

**Migration**: Use `card.review_requested`, `card.review_approved`, and `card.review_rejected`. Stored `card.review_returned` events are skipped on load.

### Requirement: Review controls and prompts on both surfaces

**Reason**: Split into `Request review control and prompt` here and the reviewer controls in `review-approval`; `Request changes` no longer exists.

**Migration**: Use `Approve` and the `Send to …` controls on a Review card.

### Requirement: Review acceptance matrix

**Reason**: Rows for `returnFromReview` and `reviewReturnReason` are obsolete; replaced by `Request review acceptance matrix`.

**Migration**: See the new matrix and the reviewer acceptance scenarios in `review-approval`.

### Requirement: Review textarea has a visible required label

**Reason**: The return-reason textarea no longer exists; the request label is renamed to `Work report` in `Work report textarea has a visible required label`.

**Migration**: Reviewer prompt labels are defined in `review-approval`.
