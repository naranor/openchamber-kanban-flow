## ADDED Requirements

### Requirement: Question text is stored on the awaiting-input event

`card.awaiting_input` MAY carry `questionText`. The field MUST be a non-blank string and MUST be present only when `awaitingInput` is `question`. Serialization MUST omit the field when it is absent. A stored `card.awaiting_input` whose `questionText` is present and is not a non-blank string, or whose `awaitingInput` is not `question`, MUST be treated as malformed. The field MUST NOT be copied onto `TaskCard` and MUST NOT write `blockReason`, `blockRetryCount`, or comments.

The service MUST build `questionText` only from `question-asked` content whose `type` is `question-asked`. For `ask.kind` `form`, it MUST take `ask.title` when `title.trim()` is not empty, then for each field in `ask.fields` order: `field.title` when its trim is not empty, `field.description` when it is a string and its trim is not empty, then each `options[].label` when that label's trim is not empty. The kept pieces MUST be joined with `\n`, each piece kept as given. For `ask.kind` `page`, `questionText` MUST be `ask.title` when `ask.title.trim()` is not empty, otherwise the field MUST be omitted. Missing content, a different content type, or an empty result MUST omit `questionText`. The service MUST NOT read session messages, `sessions.lastReply`, or any text that is not on that event content. `permission-asked` and poller `blockAwaitingInput` with kind `unknown` MUST omit `questionText`.

#### Scenario: Form text keeps title, field text, and option labels

- **WHEN** `question-asked` content is a form with title `Pick a path`, one field titled `Decision` with description `Choose one` and option labels `A` and `B`
- **THEN** the stored `card.awaiting_input` has `questionText` equal to `Pick a path\nDecision\nChoose one\nA\nB`

#### Scenario: Page text is the host title

- **WHEN** `question-asked` content is a page with title `Page`
- **THEN** the stored `card.awaiting_input` has `questionText` `Page`

#### Scenario: Missing content omits question text

- **WHEN** `question-asked` arrives without content and the running card is blocked for input
- **THEN** the stored `card.awaiting_input` omits `questionText` and the card still has no `blockReason`

#### Scenario: Permission event stores no question text

- **WHEN** `permission-asked` blocks a running card
- **THEN** the stored `card.awaiting_input` omits `questionText`

## MODIFIED Requirements

### Requirement: Domain function blockAwaitingInput

The domain MUST export `blockAwaitingInput(board, { id, kind, nowIso, questionText? })` with `kind` one of `'question' | 'permission' | 'unknown'`. It MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `running` → `Card must be in Running to await input`; blank or absent `assigneeSessionId` → `Card has no session to await input`; `questionText` present while `kind` is not `question` → `Question text is only allowed for question`; `questionText` present and not a non-blank string → `Question text is required`. On success it MUST close the open run attempt (when present) with `outcome: 'blocked'`, `endedAtIso: nowIso`, and `summary` equal to `Waiting for user input: <kind>`; move the card to `blocked` with `blockType: 'needs_input'` and `awaitingInput: kind`; and preserve `assigneeProjectId`, `assigneeSessionId`, and prior `runAttempts`. It MUST NOT apply the same-reason Triage rule and MUST NOT touch `blockReason`, `blockRetryCount`, or `blockedFromReview`. It MUST NOT store `questionText` on the card. Events MUST be `card.run_ended` (when an attempt closed), `card.awaiting_input` `{ kind, cardId, awaitingInput, timestamp }` plus `questionText` only when the input carried a non-blank `questionText`, then `card.moved`.

#### Scenario: Question block closes the attempt and keeps the session

- **WHEN** a running card with session `ses-1` and an open attempt receives `blockAwaitingInput` with kind `question`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'`, `assigneeSessionId: 'ses-1'`, and its attempt is closed as `blocked` with summary `Waiting for user input: question`

#### Scenario: Repeated waits never route to Triage

- **WHEN** a card is blocked by `blockAwaitingInput`, resumed, and blocked by `blockAwaitingInput` again
- **THEN** the second landing column is `blocked`

#### Scenario: Card outside running is refused

- **WHEN** `blockAwaitingInput` runs on a card in `ready`
- **THEN** it throws `Card must be in Running to await input` with no board mutation

#### Scenario: Card without session is refused

- **WHEN** `blockAwaitingInput` runs on a running card without `assigneeSessionId`
- **THEN** it throws `Card has no session to await input` with no board mutation

#### Scenario: Unknown kind block

- **WHEN** a running card with session `ses-1` and an open attempt receives `blockAwaitingInput` with kind `unknown`
- **THEN** the card is in `blocked` with `awaitingInput: 'unknown'` and its attempt summary is `Waiting for user input: unknown`

#### Scenario: Question text stays off the card

- **WHEN** a running card with session `ses-1` receives `blockAwaitingInput` with kind `question` and `questionText` `Need a port map`
- **THEN** the card is `blocked` with `awaitingInput: 'question'`, the card has no `blockReason`, and the `card.awaiting_input` event carries `questionText` `Need a port map`

#### Scenario: Question text on permission is refused

- **WHEN** `blockAwaitingInput` runs with kind `permission` and `questionText` `Need a port map`
- **THEN** it throws `Question text is only allowed for question` with no board mutation

### Requirement: Service blocks a running card on question and permission events

The service MUST handle `question-asked` and `permission-asked` events. For a single matched running card with `goal !== true` and an event with `session.parentId === null`, the board `agentAskPolicy` decides the plan. When the key is omitted or `stop`, the service MUST apply `blockAwaitingInput` with kind `question` or `permission`. When the key is `auto-answer`, a `permission-asked` event whose `event.permission.requestId` is a non-blank string MUST call `sessions.answerPermission` with the stored `agentPermissionDecision` and MUST NOT write the board. A `question-asked` event whose `event.question.kind` is `form` and whose `event.question.id` is a non-blank string MUST call `sessions.answerForm` with that id, `values` `null`, and `agentQuestionMessage`, and MUST NOT write the board. A page question, a missing id, or a rejected host answer MUST apply `blockAwaitingInput` and append an agent comment: `Auto-answer has no permission request id`, `Auto-answer cannot answer this question`, or `Auto-answer failed: ` plus the error message. When that `blockAwaitingInput` is for `question-asked` and the question-text rule yields a non-blank string, the command MUST carry that string as `questionText`. The write MUST be one write and one `kanban-flow.board-changed` emit. The dispatcher wake after a write MUST run as for other leaves of `running`. Unmatched sessions, goal cards, ambiguous matches, and subagent sessions MUST follow the lookup rules of `session-turn-review`. These commands MUST NOT be reachable through `POST /v1/apply`. The service MUST NOT invent a permission decision or a form field value.

#### Scenario: Question event blocks the running card

- **WHEN** a running card with session `ses-1` receives `question-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'` and the answer is 200 `{ ok: true }`

#### Scenario: Omitted policy still blocks on a question

- **WHEN** a running card with session `ses-1` on a board with no `agentAskPolicy` receives `question-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'` and the answer is 200 `{ ok: true }`

#### Scenario: Permission event blocks the running card

- **WHEN** a running card with session `ses-1` and no `agentAskPolicy` receives `permission-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'permission'`

#### Scenario: Auto-answer allows the permission and stays running

- **WHEN** the board has `agentAskPolicy` `auto-answer`, `agentPermissionDecision` `allow`, and a question message, and `permission-asked` carries `permission.requestId` `req-1`
- **THEN** `answerPermission` is called with `allow` for `req-1` and the card stays `running`

#### Scenario: Page question stops blocked with a comment

- **WHEN** `auto-answer` is set and `question-asked` has `question.kind` `page`
- **THEN** the card is `blocked` with `awaitingInput` `question` and an agent comment `Auto-answer cannot answer this question`

#### Scenario: Ask event for a goal card changes nothing

- **WHEN** a running card with `goal === true` receives `question-asked`
- **THEN** the card stays in `running`

#### Scenario: Freed slot wakes the dispatcher

- **WHEN** a running card is blocked by an ask event while a ready card waits and a slot becomes free
- **THEN** the dispatcher pass starts the ready card

#### Scenario: Failed auto-answer still stores the page title

- **WHEN** `auto-answer` is set, `question-asked` has `question.kind` `page`, and content ask title is `Page`
- **THEN** the card is `blocked` with `awaitingInput` `question`, the agent comment is `Auto-answer cannot answer this question`, and the `card.awaiting_input` event has `questionText` `Page`
