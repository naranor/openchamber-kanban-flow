## MODIFIED Requirements

### Requirement: Dispatch idle reasons

The domain MUST export `explainDispatchIdle(board, nowIso)`. The result MUST list only these reasons. When `maxConcurrentRunning` is unset, the first reason MUST be `{ code: 'dispatcher_off', message: 'Dispatcher is off: maxConcurrentRunning is unset' }` with no `cardId`, including when there are no `ready` cards. When `dispatchFailureLimit` is unset, the next board-level reason MUST be `{ code: 'failure_limit_unset', message: 'limit unset' }` with no `cardId`. When `dispatchFailureLimit` is set, that reason MUST be absent. Each `ready` card, in `cardsInColumn` order, MUST then contribute, in this order, only the reasons that apply: `missing_project` with message `Project is required to start` when the card has no project and `defaultProjectId` is unset; `open_parent` with the same message `validateCardReadyToStart` throws for open parents; `future_schedule` with message `Scheduled start is in the future` when `scheduledAtIso > nowIso`. A ready card that the default project would fill MUST NOT receive `missing_project`. After those ready reasons, each card in `cardsInColumn(board, 'blocked')` MUST contribute exactly one reason: `blocked_needs_input` with message `Blocked needs input` when `blockType` is `needs_input` and `awaitingInput` is omitted; `blocked_needs_input` with message `Blocked needs input: <kind>` when `awaitingInput` is set; `blocked_dependency` with message `Blocked on a dependency` when `blockType` is `dependency`; `blocked_capability` with message `Blocked on capability` when `blockType` is `capability`. No reason MAY name a full cap. `failure_limit_unset` MUST NOT by itself stop a claim pass. The board UI MUST render `section.board-dispatch-idle` outside the settings dialog when the list is non-empty, one line per reason, and MUST omit that section when the list is empty. `GET /v1/boards/:slug/dispatch-idle` MUST require bearer auth, MUST use the service clock as `nowIso`, MUST return `200` `{ reasons }` for an active board, and MUST use the same unknown-or-archived slug error as `GET /v1/document`. `kanban_diagnostics` MUST print each reason as `<cardId>: <message>` when `cardId` is set and as `<message>` when it is not.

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

#### Scenario: Blocked cards are reported after ready reasons

- **WHEN** one blocked card has `blockType` `needs_input` and `awaitingInput` `question`, and another has `blockType` `dependency`
- **THEN** the reasons include `Blocked needs input: question` and `Blocked on a dependency` with those card ids, after any ready reasons

#### Scenario: Board shows the idle section

- **WHEN** the board is painted and `maxConcurrentRunning` is unset
- **THEN** `section.board-dispatch-idle` is in the document outside the settings dialog and its text includes `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Unset failure limit shows the warning

- **WHEN** `dispatchFailureLimit` is omitted
- **THEN** `explainDispatchIdle` includes `failure_limit_unset` with message `limit unset` and no `cardId`, and the painted idle section includes `limit unset`

#### Scenario: A set failure limit omits the warning

- **WHEN** `dispatchFailureLimit` is `2` and `maxConcurrentRunning` is `1` and no ready or blocked card has an idle reason
- **THEN** `explainDispatchIdle` does not include `failure_limit_unset` and the idle section is omitted
