# review-handoff Specification

## Purpose

The board MUST support a durable review handoff from a running card to a reviewer and a parent-aware return for changes without treating review as a block.

## Requirements

### Requirement: Request review command and work report lifecycle

The domain MUST expose `requestReview` accepting `{ id: string; summary: string; nowIso: string }` and validate, in order, card existence, `summary.trim() !== ''`, and `columnId === 'running'`. It MUST throw `Card not found: <id>`, `Review summary is required`, or `Card must be in Running to request review` respectively. Parent openness MUST NOT be validated. On success it MUST move the card to `review`, store the worker's report in `workReport` verbatim (equal to `summary`), MUST NOT write `reviewSummary`, preserve assignee fields, set `updatedAtIso` to `nowIso`, close any open run attempt as `abandoned` with `summary` equal to the same text verbatim and `endedAtIso: nowIso` per `run-history`, and return a non-mutating board result. When no open attempt exists, it MUST NOT append a synthetic attempt row.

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

#### Scenario: Request review requires a running card

- **WHEN** a missing card, blank summary, or non-running card requests review
- **THEN** the exact validation errors are returned in that order and the board is unchanged

#### Scenario: Request review without an open attempt

- **WHEN** a running card with an open direct parent and no open run attempt requests review with summary `"  Ready for review  "`
- **THEN** it moves to `review`, stores that exact summary in `workReport`, preserves assignee fields and unchanged `runAttempts`, and updates `updatedAtIso`

#### Scenario: Re-request replaces the work report

- **WHEN** a card that left `review` and returned to `running` requests review again
- **THEN** the new `workReport` replaces any old one

#### Scenario: Block from review omits both report fields

- **WHEN** a card in `review` with `workReport: "Ship it"` and `reviewSummary: "Looks fine"` receives successful typed `blockCard`
- **THEN** the resulting card omits `workReport` and `reviewSummary`

#### Scenario: Unblock to review does not restore report fields

- **WHEN** a card blocked from `review` is unblocked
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

### Requirement: Review interception and raw move parity

Drag and `Move to` targeting `review` MUST be intercepted only when the current card is in `running`; they MUST open the same request-review prompt and MUST call `requestReview` after confirmation. A cancel MUST leave the card unchanged. Targeting `review` from any other source column MUST remain a raw `moveCard` operation subject to domain rules. Raw `POST /v1/apply` `moveCard` to `review` without a summary MUST remain allowed and MUST not create a summary.

#### Scenario: Running drag to review opens the review prompt

- **WHEN** a running card is dragged or selected with `Move to` and the target is `review`
- **THEN** no raw move is sent, the review prompt is shown, and confirmation calls `requestReview`

#### Scenario: Non-running raw move remains available

- **WHEN** a non-running card is moved to `review` by raw apply
- **THEN** the service applies `moveCard` and leaves both review fields unset or preserved per lifecycle

### Requirement: Request review acceptance matrix

The implementation MUST satisfy this acceptance matrix:

| Case | Required result |
| --- | --- |
| Re-request | Replaces `workReport` |
| Event sequence | `review_requested`, then `card.moved` |
| Block from review | Omits `workReport` and `reviewSummary` |
| Unblock to review | Does not restore `workReport` or `reviewSummary` |
| Agent move to review | Plugin rejects and names `kanban_request_review` |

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

### Requirement: Bulk status refuses running target

When bulk change status picker target is `running`, the surface MUST refuse the whole action before any apply with exact message `Start and dispatcher own running`. Bulk MUST NOT start sessions or move cards to `running`.

#### Scenario: Running picker zero applies

- **WHEN** the user selects bulk change status and chooses `running`
- **THEN** zero card applies run and the bar shows `Start and dispatcher own running`

### Requirement: Request review respects goal match gate

`requestReview` MUST fail with `Goal judge match required` when `goal === true` and `goalJudgeStatus` is not `match`. A successful goal-gated `requestReview` MUST move the card out of `running` into `review` and MUST omit goal runtime count/status/hashes while preserving `goal` and `goalMoveLimit`.

#### Scenario: Request review without match refused

- **WHEN** a `running` goal card without match requests review
- **THEN** it fails with `Goal judge match required`

#### Scenario: Matched request review clears runtime

- **WHEN** a `running` goal card with `goalJudgeStatus: 'match'` successfully requests review
- **THEN** the card is in `review` and goal runtime count/status/hashes are omitted while `goal` remains true

### Requirement: Review prompt mounts in chrome dialog

Request review, Approve, and reject prompts (`div.card-review-prompt` with textarea, Confirm, Cancel, error) MUST mount inside `dialog.board-chrome-dialog` per `surface-form-chrome` and MUST NOT mount inside `section.card-detail`. `section.card-review` trigger buttons remain in detail Work grouping. Closing detail MUST still cancel the prompt. No prompt path may call `focus()` or `scrollIntoView`.

#### Scenario: Request review opens dialog

- **WHEN** a running card presses Request review
- **THEN** `div.card-review-prompt` appears inside an open chrome dialog with primary Confirm

### Requirement: Work report textarea has a visible required label

The request-review textarea MUST have a visible label whose text includes `Work report` and `required`. A placeholder or `aria-label` alone MUST NOT satisfy the visible label. Confirm and Cancel command routing MUST stay unchanged.

#### Scenario: Request review shows Work report

- **WHEN** a running card opens Request review
- **THEN** the textarea has a visible label that includes `Work report` and `required`

### Requirement: Review errors alert and Cancel stays available

Blank input, domain errors, and apply failures MUST show in `.card-review-prompt-error` with `role="alert"`. The textarea MUST set `aria-invalid` and `aria-describedby` to that error. Cancel MUST stay enabled while the review apply is in flight and MUST dismiss without apply, ignoring that result. The dialog MUST follow `surface-form-chrome` for accessible name and card title in the heading. The living ban on `focus()` and `scrollIntoView` in the review prompt path MUST remain.

#### Scenario: Blank review text alerts

- **WHEN** the user confirms either prompt with blank text
- **THEN** the prompt stays open, the error has `role="alert"`, and no review apply runs

#### Scenario: Cancel during review apply

- **WHEN** Confirm is in flight and the user activates Cancel
- **THEN** the prompt closes and that in-flight request does not move the card

### Requirement: Review prompt primary names the action

The review gate primary control MUST use action-named copy such as `Request review` or `Confirm review`, not bare `Confirm` alone when that would be ambiguous.

#### Scenario: Review primary is specific

- **WHEN** the review prompt dialog is open
- **THEN** the primary control text is not only the exact string `Confirm`

### Requirement: Request review then policy

`requestReview` MUST still require `running`, a non-blank summary, no open direct parents, and a non-blank `nowIso`. It MUST still write `workReport` and omit `reviewSummary` on entry to `review`. After that command is stored, the review-policy helper from `review-approval` MUST run before the response or the session-event follow-up is finished. Idle forced review MUST use the same helper. A goal card without `goalJudgeStatus: 'match'` MUST still fail `requestReview` with `Goal judge match required` before any policy helper.

#### Scenario: Work report is kept when auto-approve finishes

- **WHEN** policy is `auto-approve` and `requestReview` is applied with summary `built it` on a card with no PR field
- **THEN** the card in `done` has `workReport` `built it`

#### Scenario: Goal gate still runs first

- **WHEN** a running goal card has no match and `requestReview` is applied under `auto-approve`
- **THEN** the error is `Goal judge match required` and the column stays `running`
