## ADDED Requirements

### Requirement: Board default project setting

`BoardState` MUST support optional `defaultProjectId` (string). `createEmptyBoard` MUST omit it. `setBoardDispatcherSettings` MUST accept optional `defaultProjectId`: omitted input keeps the current value, `null` omits the key, a string whose trim is empty MUST throw `Default project id is required` and MUST NOT change the board, and any other string MUST be stored verbatim. The service apply wire MUST allow `defaultProjectId` as `null` or a non-blank string on `setBoardDispatcherSettings` and MUST reject a blank string with `400` `Invalid apply wire`. The board-settings dispatcher section MUST show a text field labeled `Default project` with a visible hint `Empty leaves the default project off`. An empty draft MUST send `null` and MUST NOT send a project id. `maxConcurrentRunning` MUST remain unset until a person sets it. This change MUST NOT write a numeric default for that cap.

#### Scenario: Empty default project stays off

- **WHEN** dispatcher settings are saved with an empty Default project draft
- **THEN** the apply input sends `defaultProjectId: null` and the stored board omits `defaultProjectId`

#### Scenario: Saved default project round-trips through settings

- **WHEN** the user enters project id `p1` and saves dispatcher settings
- **THEN** the board stores `defaultProjectId` `p1` and the next open shows `p1`

#### Scenario: Blank default project is rejected

- **WHEN** `setBoardDispatcherSettings` is called with `defaultProjectId` `   `
- **THEN** it throws `Default project id is required` and the previous board is unchanged

### Requirement: Agent ready create resolves the board default project

`resolveAgentAssigneeProject` MUST return a requested non-blank string unchanged. When the request is absent, `null`, or blank after trim, and `columnId` is `ready`, and `defaultProjectId` is a non-blank string, it MUST return that default. Otherwise it MUST return the original request. `createCard` with `agentPlacement: true` MUST apply that result before `assertAgentCreateColumn`. `createCardGraph` MUST assert and store the same resolved id. A ready create that still has no project MUST throw `Project is required to create a ready card`. A non-ready create MUST NOT receive `defaultProjectId`. An explicit non-blank agent project MUST be stored even when a different default is set. Human create (`agentPlacement` not `true`) MUST NOT copy the default onto the new card.

#### Scenario: Agent ready create uses the default

- **WHEN** `createCard` runs with `agentPlacement: true`, column `ready`, no `assigneeProjectId`, and board `defaultProjectId` `p1`
- **THEN** the stored card is `ready` with `assigneeProjectId` `p1`

#### Scenario: Agent ready create without default is rejected

- **WHEN** `createCard` runs with `agentPlacement: true`, column `ready`, no `assigneeProjectId`, and no `defaultProjectId`
- **THEN** it throws `Project is required to create a ready card`

#### Scenario: Agent project wins over the default

- **WHEN** `createCard` runs with `agentPlacement: true`, column `ready`, `assigneeProjectId` `agent-p`, and board `defaultProjectId` `board-p`
- **THEN** the stored card has `assigneeProjectId` `agent-p`

#### Scenario: Graph ready node uses the default

- **WHEN** `createCardGraph` creates a `ready` node that omits `assigneeProjectId` and the board default is `p1`
- **THEN** that card is stored with `assigneeProjectId` `p1`

#### Scenario: Todo create does not take the default

- **WHEN** `createCard` runs with `agentPlacement: true`, column `todo`, no project, and board `defaultProjectId` `p1`
- **THEN** the stored card omits `assigneeProjectId`

### Requirement: Claim applies the default project before preflight

`prepareNextClaim` MUST, for a claim candidate whose `assigneeProjectId` is absent, when `defaultProjectId` is set, assign that project with `setCardAssignee` and append a `card.assigned` event before `validateCardReadyToStart`. The following claim MUST use that project id. When the default is unset, a candidate with no project MUST still fail preflight with `Project is required to start` and MUST follow the living failure-count rules. Open parents and a future `scheduledAtIso` MUST remain excluded by `listDispatchClaimCandidates` and MUST NOT be assigned on that pass. Unset `maxConcurrentRunning` MUST still prepare no claim.

#### Scenario: Ready card without a project starts when cap and default are set

- **WHEN** `maxConcurrentRunning` is `1`, `defaultProjectId` is `p1`, and a `ready` card has no `assigneeProjectId`
- **THEN** `prepareNextClaim` assigns `p1`, records `card.assigned`, and returns a prepared claim whose `projectId` is `p1`

#### Scenario: No default still fails preflight

- **WHEN** `maxConcurrentRunning` is set, `defaultProjectId` is unset, and a `ready` card has no project
- **THEN** no session is prepared and the failure follows the living `Project is required to start` path

#### Scenario: Unset cap does not claim

- **WHEN** `maxConcurrentRunning` is unset and `defaultProjectId` is `p1`
- **THEN** `prepareNextClaim` returns no prepared claim

### Requirement: Dispatch idle reasons

The domain MUST export `explainDispatchIdle(board, nowIso)`. The result MUST list only these reasons. When `maxConcurrentRunning` is unset, the first reason MUST be `{ code: 'dispatcher_off', message: 'Dispatcher is off: maxConcurrentRunning is unset' }` with no `cardId`, including when there are no `ready` cards. Each `ready` card, in `cardsInColumn` order, MUST then contribute, in this order, only the reasons that apply: `missing_project` with message `Project is required to start` when the card has no project and `defaultProjectId` is unset; `open_parent` with the same message `validateCardReadyToStart` throws for open parents; `future_schedule` with message `Scheduled start is in the future` when `scheduledAtIso > nowIso`. A ready card that the default project would fill MUST NOT receive `missing_project`. No reason MAY name a full cap. The board UI MUST render `section.board-dispatch-idle` outside the settings dialog when the list is non-empty, one line per reason, and MUST omit that section when the list is empty. `GET /v1/boards/:slug/dispatch-idle` MUST require bearer auth, MUST use the service clock as `nowIso`, MUST return `200` `{ reasons }` for an active board, and MUST use the same unknown-or-archived slug error as `GET /v1/document`.

#### Scenario: Unset cap is the dispatcher-off reason

- **WHEN** `explainDispatchIdle` runs for a board with no `maxConcurrentRunning`
- **THEN** the reasons include `dispatcher_off` and message `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Missing project is reported only without a default

- **WHEN** a `ready` card has no project and `defaultProjectId` is unset
- **THEN** the reasons include that card id with `missing_project` and message `Project is required to start`

#### Scenario: Default project suppresses the missing-project reason

- **WHEN** a `ready` card has no project, `defaultProjectId` is `p1`, and `maxConcurrentRunning` is `1`
- **THEN** the reasons do not include `missing_project` for that card

#### Scenario: Open parent and future schedule are reported

- **WHEN** one `ready` card has an open parent and another has `scheduledAtIso` after `nowIso`
- **THEN** the reasons include `open_parent` for the first and `future_schedule` with message `Scheduled start is in the future` for the second

#### Scenario: Board shows the idle section

- **WHEN** the board is painted and `maxConcurrentRunning` is unset
- **THEN** `section.board-dispatch-idle` is in the document outside the settings dialog and its text includes `Dispatcher is off: maxConcurrentRunning is unset`

## MODIFIED Requirements

### Requirement: Dispatcher settings UI lives in board-settings dialog

Guest presentation of dispatcher fields and Save MUST follow `surface-form-chrome` and the modified `board-filters` dispatcher strip: mount only inside `dialog.board-settings-dialog`. Domain and wire `setBoardDispatcherSettings` MUST keep the living numeric patch semantics and MUST also accept optional `defaultProjectId` as specified by the board default project requirement. The Default project control MUST be mounted inside that same dispatcher section.

#### Scenario: No in-flow dispatcher strip

- **WHEN** the board paints with settings dialog closed
- **THEN** `section.board-dispatcher-settings` is absent from the document flow above `.board-columns`
