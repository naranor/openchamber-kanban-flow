# review-approval Specification

## Purpose

TBD - created by archiving change review-approve-require-triage-remarks. Replace with a real purpose.

## Requirements

### Requirement: Reviewer report and worker report are separate fields

`TaskCard` MAY carry `workReport?: string` (the worker's last reply) and `reviewSummary?: string` (the reviewer's report: a confirmation or remarks). Each MUST be omitted when unset and, when present, MUST be a non-blank string stored verbatim. `workReport` MUST be written only by `requestReview`. `reviewSummary` MUST be written only by `approveReview` and `rejectReview`. `reviewSummary` MUST be cleared by any move whose target column is not `review`, except that `approveReview` and `rejectReview` set it after their own move. `workReport` MUST be cleared by any move whose target column is not `review`, `done`, or `archived`, so an approved card keeps its `workReport` in `done` and `archived` and dependent cards can read it; leaving to any other column drops it. A reviewer action MUST NOT write `blockReason`, `blockType`, or `blockRetryCount`; those belong to cards moved to Blocked. `TaskCard` MUST NOT carry `reviewReturnReason`: the task loader MUST NOT pick that key up from stored data and the serializer MUST NOT write it. Storage load and serialize MUST validate and round-trip `workReport` exactly like `reviewSummary` (a blank or non-string value MUST be rejected). `GET /v1/cards/:id` MUST include `workReport` and `reviewSummary` when set and omit them otherwise, and MUST NOT include `reviewReturnReason`. Each entry of the `parents` array in that response MUST include `workReport` when the parent is in `done` or `archived` and has one, next to the existing `completionSummary` rule, so a dependent card reads an approved parent's result directly. The agent `kanban_show` text MUST print `Work report: <text>` and `Review summary: <text>` for the respective set fields, and `Work report: <text>` under each parent that has one.

#### Scenario: Work report and review summary round-trip

- **WHEN** a card carries `workReport: 'built it'` and `reviewSummary: 'ok'` and is serialized and loaded
- **THEN** both fields are equal to the originals and a blank value for either is rejected on load

#### Scenario: Stored reviewReturnReason is not picked up

- **WHEN** a stored card contains `reviewReturnReason: 'old'`
- **THEN** loading succeeds, the loaded card has no `reviewReturnReason` key, and serializing it does not write the key

#### Scenario: Show omits unset report fields

- **WHEN** `GET /v1/cards/:id` is requested for a `review` card with `workReport` only
- **THEN** the body has `workReport` and has no `reviewSummary` key

#### Scenario: Child sees the approved parent's work report

- **WHEN** a parent was approved from `review` with `workReport: 'built it'` and `GET /v1/cards/:id` is requested for its child
- **THEN** the parent entry in `parents` has `workReport: 'built it'` and no `completionSummary` key

#### Scenario: Work report is kept in done and archived and dropped elsewhere

- **WHEN** an approved card with a `workReport` is moved to `archived`, and another approved card with a `workReport` is moved to `todo`
- **THEN** the archived card keeps its `workReport` and the `todo` card has none

### Requirement: approveReview moves a Review card to Done

The domain MUST expose `approveReview(board, { id: string; summary?: string; nowIso: string })`. It MUST validate, in order: card exists (`Card not found: <id>`), `columnId === 'review'` (`Card must be in Review to approve`), when `summary` is present it is non-blank after trim (`Review approval summary must not be blank`), and `nowIso` non-blank (`Timestamp is required`). Parent openness MUST NOT be validated. On success it MUST move the card to `done` with decomposed-parent join when applicable, set `reviewSummary` verbatim when `summary` is present (omit the key otherwise), keep `workReport` unchanged, MUST NOT write `completionSummary`, MUST NOT change `runAttempts`, and set `updatedAtIso` to `nowIso`. It MUST NOT mutate its input board when it throws.

#### Scenario: Approve with a summary

- **WHEN** a `review` card with `workReport: 'built it'` is approved with summary `'  verified  '`
- **THEN** the card is in `done`, `reviewSummary` is `'  verified  '`, `workReport` is still `'built it'`, `completionSummary` is absent, and `runAttempts` is unchanged

#### Scenario: Approve without a summary

- **WHEN** a `review` card is approved with `summary` absent
- **THEN** the card is in `done` and has no `reviewSummary` key

#### Scenario: Approve validation errors in order

- **WHEN** approve is called for a missing card, for a card not in `review`, and for a `review` card with summary `'   '`
- **THEN** the errors are `Card not found: <id>`, `Card must be in Review to approve`, and `Review approval summary must not be blank`, and the board is unchanged each time

#### Scenario: Approve does not cascade children to ready

- **WHEN** a `review` card with a child in `todo` is approved to `done`
- **THEN** the child stays in `todo`

### Requirement: rejectReview sends a Review card to Triage, To Do, or Ready with remarks

The domain MUST expose `rejectReview(board, { id: string; columnId: 'triage' | 'todo' | 'ready'; reason: string; nowIso: string })`. It MUST validate, in order: card exists (`Card not found: <id>`), `columnId === 'review'` (`Card must be in Review to reject`), target column is one of the three (`Review can only be rejected to triage, todo, or ready`), `reason.trim() !== ''` (`Review remarks are required`), `nowIso` non-blank (`Timestamp is required`), then for target `ready` the existing rule that the card has no unfinished direct children (`Cannot move card to Ready while direct children are not Done: …`). On success it MUST move the card to the target column, set `reviewSummary` to `reason` verbatim, omit `workReport` and `blockedFromReview`, omit `triageSpecified` when the target is `triage`, and MUST NOT write, clear, or change `blockReason`, `blockType`, or `blockRetryCount`. It MUST NOT mutate its input board when it throws. `requestTriage` for a card in `review` MUST throw `Use rejectReview to send a card in Review to triage` with no mutation. Public `moveCard` from `review` to `triage`, `todo`, `ready`, or `done` MUST throw `Use approveReview or rejectReview to leave Review` with no mutation, evaluated before the generic placement error. `columnPlacementTargets` for a `review` card MUST list `triage`, `todo`, `done`, and `ready` (the last only when the card has no unfinished direct children) so surfaces can offer them; surfaces MUST NOT send a raw move for those targets.

#### Scenario: Reject to Triage with remarks

- **WHEN** `rejectReview` runs for a `review` card with `workReport: 'built it'` and `triageSpecified: true`, target `triage`, reason `'tests missing'`
- **THEN** the card is in `triage` with `reviewSummary: 'tests missing'`, has no `workReport`, no `triageSpecified`, and no `blockReason` key

#### Scenario: Reject to To Do and to Ready

- **WHEN** `rejectReview` runs for a `review` card with target `todo`, and for another `review` card without unfinished children with target `ready`
- **THEN** each card is in its target column with `reviewSummary` equal to the reason and no `workReport`

#### Scenario: Reject to Ready is refused with unfinished children

- **WHEN** `rejectReview` targets `ready` for a `review` card that has a direct child not in `done`
- **THEN** it throws `Cannot move card to Ready while direct children are not Done: …` and the board is unchanged

#### Scenario: Reject does not touch block memory

- **WHEN** `rejectReview` runs for a `review` card that carries `blockReason: 'old'` and `blockRetryCount: 1`
- **THEN** the card keeps `blockReason: 'old'` and `blockRetryCount: 1` unchanged

#### Scenario: Reject validation errors in order

- **WHEN** reject is called for a missing card, for a card not in `review`, with target `done`, and with reason `'   '`
- **THEN** the errors are `Card not found: <id>`, `Card must be in Review to reject`, `Review can only be rejected to triage, todo, or ready`, and `Review remarks are required`, and the board is unchanged each time

#### Scenario: requestTriage is refused for a Review card

- **WHEN** `requestTriage` runs for a card in `review`
- **THEN** it throws `Use rejectReview to send a card in Review to triage` and the board is unchanged

#### Scenario: Raw move out of review is rejected

- **WHEN** public `moveCard` moves a `review` card to `triage`, `todo`, `ready`, or `done`
- **THEN** it throws `Use approveReview or rejectReview to leave Review` and the board is unchanged

#### Scenario: completeCard is refused for a review card

- **WHEN** `completeCard` runs for a card in `review` with a non-blank summary
- **THEN** it throws `Use approveReview to leave Review` and the board is unchanged

#### Scenario: completeCard from running is unchanged

- **WHEN** `completeCard` runs for a card in `running`
- **THEN** the card moves to `done` with `completionSummary` as before

### Requirement: Review verdict events and timeline labels

The event model MUST add `card.review_approved` with `{ kind, cardId, summary?, timestamp }` and `card.review_rejected` with `{ kind, cardId, reason, timestamp }`, and MUST NOT include `card.review_returned`. `summary`, when present, and `reason` MUST be non-blank and stored verbatim; the `summary` key MUST be omitted when absent; unknown keys MUST be stripped on parse and serialization. `approveReview` through `applyBoardCommand` MUST emit `card.review_approved`, then primary `card.moved` (`review` → `done`), then the child cascade events, with contiguous `seq`. `rejectReview` MUST emit `card.review_rejected` then primary `card.moved` (`review` → target) and MUST NOT emit `card.triage_requested`. `eventsForCard` MUST include both events when `cardId` matches. The card event timeline MUST label them `Review approved` (or `Review approved: <summary>` with one) and `Review rejected: <reason>`.

#### Scenario: Approve event order

- **WHEN** `applyBoardCommand` applies `approveReview` with a summary to a `review` card that has a `todo` child released by it
- **THEN** events are `card.review_approved`, `card.moved` for the card, then `card.moved` for the child, in that order

#### Scenario: Approve event without summary omits the key

- **WHEN** `approveReview` is applied without a summary
- **THEN** the persisted `card.review_approved` event has no `summary` key and the timeline label is `Review approved`

#### Scenario: Reject event order

- **WHEN** `applyBoardCommand` applies `rejectReview` with target `todo` and reason `'tests missing'`
- **THEN** events are `card.review_rejected` then `card.moved` (`review` → `todo`), with no `card.triage_requested`, and the timeline label is `Review rejected: tests missing`

### Requirement: approveReview and rejectReview wire, service, and agent tools

`POST /v1/apply` MUST accept `command.type === 'approveReview'` with input keys exactly `id` (string) and optionally `summary` (string), and `command.type === 'rejectReview'` with input keys exactly `id`, `columnId`, and `reason` (all strings); `returnFromReview` MUST no longer be an accepted type (answered like any unknown type). Any other key, a wrong-typed value, or an injected `nowIso` MUST return 400 `Invalid apply wire` with no write and no emit. A successful apply MUST write once, emit one `kanban-flow.board-changed`, and enqueue the claim+stale dispatcher wake like other mutating card applies. The plugin MUST register `kanban_approve_review` with required `cardId` and required non-blank `summary` (blank → `Review summary is required`, no apply) and `kanban_reject_review` with required `cardId`, `columnId` (enum `triage`, `todo`, `ready`), and non-blank `reason` (blank → `Review remarks are required`, no apply), and MUST NOT register `kanban_return_from_review`. The plugin `kanban_move` tool, when the card status is `review` and `columnId` is `done`, MUST answer `Use kanban_approve_review to approve a card in review`; when `columnId` is `triage`, `todo`, or `ready`, MUST answer `Use kanban_reject_review to send a card in review back`.

#### Scenario: Wire accepts optional summary

- **WHEN** apply receives `approveReview` with `{ id }` or `{ id, summary: 'ok' }` for a `review` card
- **THEN** both succeed, one emit each, and the card is in `done`

#### Scenario: Wire accepts a reject with target and reason

- **WHEN** apply receives `rejectReview` with `{ id, columnId: 'todo', reason: 'tests missing' }` for a `review` card
- **THEN** it succeeds with one emit and the card is in `todo` with that `reviewSummary`

#### Scenario: Wire rejects malformed input

- **WHEN** apply receives `approveReview` with `{ id, summary: 5 }` or `{ id, extra: 1 }`, or `rejectReview` with `{ id, reason: 'x' }` or `{ id, columnId: 'todo', reason: 1 }`
- **THEN** the answer is 400 `Invalid apply wire` with no write

#### Scenario: Removed wire type is unknown

- **WHEN** apply receives `returnFromReview`
- **THEN** the answer is 400 with the unsupported type name (existing unknown-type behaviour) and no write

#### Scenario: Agent must give a summary or remarks

- **WHEN** `kanban_approve_review` is called with `summary: '  '`
- **THEN** the tool answers `Review summary is required` and no apply is sent
- **WHEN** `kanban_reject_review` is called with `reason: '  '`
- **THEN** the tool answers `Review remarks are required` and no apply is sent

#### Scenario: Agent move out of review is redirected

- **WHEN** `kanban_move` targets `done`, `triage`, `todo`, or `ready` for a card in `review`
- **THEN** the tool answers with the matching tool name and no apply is sent

### Requirement: Review card reviewer controls and prompts

For a `review` card, `section.card-review` MUST show `Approve`, `Send to Triage`, `Send to To Do`, and `Send to Ready` in `.card-review-row`; `Send to Ready` MUST be shown only when `columnPlacementTargets` lists `ready`. `Approve` MUST open `div.card-review-prompt` titled `Approve` with a textarea whose visible label includes `Approval note` and `optional`; blank text MUST be allowed and MUST call `onApproveReview(cardId, undefined)`; non-blank text MUST call `onApproveReview(cardId, text)`. Each `Send to …` control MUST open the same prompt shell titled with its target and a textarea whose visible label includes `Remarks` and `required`; blank text MUST show `Review remarks are required` in `.card-review-prompt-error` (role alert) without calling the handler; otherwise it MUST call `onRejectReview(cardId, columnId, text)` for that target. Drag and `Move to` from `review` onto `done` MUST open the approve prompt and onto `triage`, `todo`, or `ready` the matching prompt, with no raw move sent. Handlers MUST be `onApproveReview(cardId: string, summary: string | undefined): Promise<BoardState>` and `onRejectReview(cardId: string, columnId: 'triage' | 'todo' | 'ready', reason: string): Promise<BoardState>`, MUST use `applyAndSave`, MUST send `boardSlug`, and prompt cancel, failure, in-flight, chrome-dialog, and no-`focus()` rules MUST match `review-handoff`. The prompt target MUST come from the pressed control or drop target and MUST NOT have a default.

#### Scenario: Approve with empty note

- **WHEN** a review card presses `Approve` and confirms with an empty textarea
- **THEN** `onApproveReview(cardId, undefined)` is called and on success the card is shown in Done

#### Scenario: Send to Triage requires remarks

- **WHEN** a review card presses `Send to Triage` and confirms with blank text
- **THEN** the prompt stays open with `Review remarks are required` and no handler call occurs
- **WHEN** the user enters `'needs tests'` and confirms
- **THEN** `onRejectReview(cardId, 'triage', 'needs tests')` is called and the card moves to Triage with `reviewSummary: 'needs tests'` and no `blockReason`

#### Scenario: Send to Ready is hidden with unfinished children

- **WHEN** a review card has a direct child not in `done`
- **THEN** `Send to Ready` is not shown and `Send to To Do` is shown

#### Scenario: Drag from review opens the matching prompt

- **WHEN** a review card is dragged onto Done, onto To Do, or selected with `Move to` Triage
- **THEN** no raw move is sent and the approve prompt, the To Do prompt, or the Triage prompt opens respectively

### Requirement: Board review policy

`BoardState` MAY carry `reviewPolicy?: 'human' | 'auto-approve' | 'agent-review'`. Omitted means `human`. Load MUST reject any other value with the living malformed-board error. `setBoardDispatcherSettings` MUST accept `reviewPolicy?: 'human' | 'auto-approve' | 'agent-review' | null`. Null MUST omit the key. A present value other than those three MUST throw `Invalid review policy` and MUST NOT mutate the board. Serialize MUST omit the key when unset and MUST round-trip the three values. The board settings dialog MUST offer a review-policy control whose blank value saves null and whose other values are those three names. `GET` board document MUST include `reviewPolicy` only when set.

#### Scenario: Omitted policy is human

- **WHEN** a board document has no `reviewPolicy` and is loaded
- **THEN** the board omits `reviewPolicy` and resolved policy is `human`

#### Scenario: Invalid policy is rejected

- **WHEN** stored JSON has `reviewPolicy: 'skip'` or settings are saved with `reviewPolicy: 'skip'`
- **THEN** load fails with the malformed-board error and the settings command throws `Invalid review policy` with no mutation

#### Scenario: Null clears the policy

- **WHEN** settings are saved with `reviewPolicy: null` on a board that had `auto-approve`
- **THEN** the saved board omits `reviewPolicy`

### Requirement: Auto-approve leaves review when no PR field is set

When a card enters `review` and the resolved policy is `auto-approve` and `prCompletionContract` and `prBoundUrl` are both omitted, the service MUST apply `approveReview` with `summary` omitted in the same stored result. Events MUST include the move into `review` and then `card.review_approved` and the move into `done`. When either PR field is set, the service MUST leave the card in `review` and MUST NOT call the PR checks port from this shortcut. Resolved policy `human` or omitted MUST NOT auto-approve. `agent-review` MUST NOT auto-approve.

#### Scenario: Auto-approve reaches done

- **WHEN** policy is `auto-approve` and `requestReview` succeeds for a running card with no PR field
- **THEN** the stored card is in `done`, `workReport` is the review summary, and `reviewSummary` is omitted

#### Scenario: PR field stays in review

- **WHEN** policy is `auto-approve` and the card has `prCompletionContract` and `requestReview` succeeds
- **THEN** the card stays in `review` and the PR checks port is not called

#### Scenario: Human policy waits

- **WHEN** policy is omitted and `requestReview` succeeds
- **THEN** the card stays in `review`

### Requirement: Agent review verdict returns ready work to the worker

`buildReviewAgentPrompt` MUST include `boardSlug`, the card id, the title, the description, `workReport` when set, the tool name `kanban_approve_review`, and the tool name `kanban_reject_review` together with column id `ready`. It MUST tell the agent not to call `kanban_complete`. `kanban_approve_review` on that card MUST `approveReview`. `kanban_reject_review` with `columnId: 'ready'` MUST `rejectReview` to `ready` and MUST wake a claim pass. The next claim MUST be allowed to start that ready card, and `buildSessionStartPrompt` MUST include the reject `reviewSummary`. The service MUST best-effort stop the review card's `assigneeSessionId` after a successful approve or reject. Human `rejectReview` to `triage` or `todo` MUST stay allowed.

#### Scenario: Reject to ready is claimed again

- **WHEN** policy is `agent-review`, a review card's session calls `kanban_reject_review` with `columnId` `ready` and reason `fix tests`, and `maxConcurrentRunning` is set
- **THEN** the card is in `ready` with `reviewSummary` `fix tests` and a later claim pass starts a worker session whose prompt contains `fix tests`

#### Scenario: Approve from the review session reaches done

- **WHEN** the review session calls `kanban_approve_review` and the card has no PR field
- **THEN** the card is in `done` and that review session is stopped
