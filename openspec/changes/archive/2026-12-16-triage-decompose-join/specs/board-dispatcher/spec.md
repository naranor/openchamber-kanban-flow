## ADDED Requirements

### Requirement: Triage cards are claim candidates after ready cards

A claim pass that already selects ready candidates MUST then select triage candidates from unfiltered `board.tasks` where `columnId === 'triage'`, `triageDecomposedChildIds` is omitted, `assigneeSessionId` is omitted, and `triageAgentPending` is omitted. Triage order MUST match `compareCards` / `cardsInColumn(board, 'triage')`. Ready candidates MUST be considered before triage candidates. `autoDecompose` MUST NOT be read. The same `maxConcurrentRunning` rule applies: when it is unset the pass starts zero sessions, including triage. Slot count for both caps MUST be the number of tasks with `columnId === 'running'` plus triage tasks that have `triageAgentPending: true` or an `assigneeSessionId`. The per-project cap MUST use the card project when set, otherwise `defaultProjectId` when that value is non-blank. A triage card with neither MUST fail preflight with `Project is required to start` and MUST NOT be claimed.

#### Scenario: Unset cap does not start a triage card

- **WHEN** a claim pass runs with `maxConcurrentRunning` unset and a triage card has a project and no decompose marker
- **THEN** the pass starts zero sessions

#### Scenario: Triage card is claimed after ready cards

- **WHEN** `maxConcurrentRunning` is 1 and both one eligible ready card and one eligible triage card exist
- **THEN** the ready card is claimed and the triage card is not claimed on that pass

#### Scenario: Triage card starts when capacity remains

- **WHEN** `maxConcurrentRunning` is set, no ready candidate remains, and a triage card has a project, no marker, no session, and no pending flag
- **THEN** the pass prepares that triage card

#### Scenario: Marked or in-flight triage cards are skipped

- **WHEN** a triage card has `triageDecomposedChildIds` or `assigneeSessionId` or `triageAgentPending: true`
- **THEN** it is not selected as a triage candidate

### Requirement: Triage claim keeps the column and uses the triage prompt

Triage phase 1, under the catalog mutex, MUST set `triageAgentPending: true` on the card, MUST omit `triageAgentError`, and MUST leave `columnId` as `triage`. It MUST NOT use `claimCardRunning`. Outside the mutex the service MUST call `sessions.start` with `buildTriageAgentPrompt` for that card and the board slug, and with the project id stamped in the same way as a ready claim (existing project, else `defaultProjectId` via `setCardAssignee` and `card.assigned`). On attach the card MUST be in `triage` with that `assigneeSessionId`, `triageAgentPending` omitted, and `triageAgentError` omitted. On start failure the card MUST stay in `triage`, `triageAgentPending` MUST be omitted, `assigneeSessionId` MUST be omitted, and `triageAgentError` MUST be the error text. Failure counting and `blockCard` parking MUST follow the living ready-claim rules, using the same `dispatchFailureLimit`: unset leaves `dispatchFailureCount` omitted; when set, the count increments and a count at the limit parks with `blockType: 'needs_input'`. The same card MUST NOT be retried again inside the same pass after a failure. The service MUST NOT call a model.

`buildTriageAgentPrompt` MUST include `boardSlug`, the card id, the card title, the card description, and these lines: `This card is in triage`, `kanban_clarify`, `kanban_decompose`, and `Do not call kanban_complete`. It MUST NOT instruct the agent to finish with `kanban_request_review` or `kanban_block`.

#### Scenario: Successful triage claim stays in triage

- **WHEN** a triage card with project `p1` is claimed and `sessions.start` returns a session id
- **THEN** the card is in `triage` with that `assigneeSessionId`, `triageAgentPending` is omitted, and the prompt passed to `sessions.start` contains `kanban_decompose` and the card id

#### Scenario: Start failure stores triageAgentError

- **WHEN** `sessions.start` fails for a triage claim and `dispatchFailureLimit` is unset
- **THEN** the card stays in `triage` without `assigneeSessionId` and without `triageAgentPending`, and `triageAgentError` equals the error text

#### Scenario: Next pass retries a triage card that has an error

- **WHEN** a later claim pass runs for a triage card that has `triageAgentError` and no session, no pending flag, and no marker, and the cap allows a slot
- **THEN** the card is selected again

### Requirement: Create into triage wakes claim

`wakeModeAfterApply` for `createCard` and `createCardGraph` MUST return `claim` when the apply adds a task whose `columnId` is `triage`, including when it adds no `ready` task. Idempotent create replay MUST still wake nothing. Service start MUST keep enqueueing one claim pass per non-archived board, and that pass MUST include triage candidates so cards created while the UI was closed are claimed without a surface.

#### Scenario: Create into triage wakes claim

- **WHEN** `createCard` adds a card in `triage` and no card in `ready`
- **THEN** `wakeModeAfterApply` returns `claim`

#### Scenario: Service start claims an existing triage card

- **WHEN** the service starts with a non-archived board that already has an eligible triage card and `maxConcurrentRunning` set
- **THEN** a claim pass runs without a guest apply and prepares that card

### Requirement: Joined parent uses the assembler prompt

When `buildSessionStartPrompt` runs for a card whose `triageDecomposedChildIds` is set, the prompt MUST include a section that contains `Assembler`, `kanban_show`, each child id, `workReport`, `completionSummary`, and `kanban_complete`. Cards that omit `triageDecomposedChildIds` MUST NOT include that Assembler section.

#### Scenario: Assembler prompt names each child

- **WHEN** a ready parent with `triageDecomposedChildIds: ['c1','c2','c3']` is claimed
- **THEN** the session prompt contains `Assembler`, `kanban_show`, `c1`, `c2`, `c3`, and `kanban_complete`

#### Scenario: Ordinary ready card has no assembler section

- **WHEN** `buildSessionStartPrompt` runs for a ready card that omits `triageDecomposedChildIds`
- **THEN** the prompt does not contain a line `Assembler:`
