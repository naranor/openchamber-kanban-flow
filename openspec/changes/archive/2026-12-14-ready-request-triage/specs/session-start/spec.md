## ADDED Requirements

### Requirement: Start does not require triageSpecified

`validateCardReadyToStart` and `startCardSession` MUST NOT require `triageSpecified`. A card in `ready` without the marker MUST pass the triage check and continue with living gates (unfinished children, open attempt, project, open parents) in living order after the ready-column check.

#### Scenario: Unmarked ready card may start when other gates pass

- **WHEN** `validateCardReadyToStart` runs for a `ready` card without `triageSpecified`, with `assigneeProjectId` set, no open attempt, no unfinished direct children, and no open parents
- **THEN** it returns the card and does not throw `Card requires triage`

#### Scenario: startCardSession succeeds for unmarked ready card

- **WHEN** `startCardSession` runs for that same unmarked ready assigned card with matching `projectId` and a non-blank `sessionId`
- **THEN** the card moves to `running` with an open attempt

#### Scenario: Create in Ready then Start without marker

- **WHEN** a card is created in `ready` without `triageSpecified`, assigned a project, and `validateCardReadyToStart` runs
- **THEN** it does not throw `Card requires triage`

#### Scenario: Start still requires ready column

- **WHEN** `validateCardReadyToStart` runs for a `todo` card without `triageSpecified`
- **THEN** it throws `Card must be in ready to start: todo`
