## ADDED Requirements

### Requirement: Move into done subject to PR gate

When `moveCard` targets `columnId: 'done'` and the card has `prCompletionContract` and/or `prBoundUrl`, the service MUST apply the PR completion gate before writing the move. Failed checks MUST leave the card in its previous column and record `card.pr_completion_rejected`. Moves into other columns MUST NOT call the checks port for this reason. A `moveCard` into `done` when the card is already in `done` MUST keep the existing domain error and MUST NOT call the port.

#### Scenario: Failed checks block move to done

- **WHEN** a contracted card in `review` is moved to `done` and the port returns rejected
- **THEN** the card remains in `review` and a rejection event is recorded

#### Scenario: Move to todo skips port

- **WHEN** a contracted card is moved to `todo`
- **THEN** the checks port is not called

#### Scenario: Already in done move skips port

- **WHEN** a contracted card already in `done` receives `moveCard` to `done`
- **THEN** the living already-in-column domain error is returned, the checks port is not called, and no `card.pr_completion_rejected` event is written
