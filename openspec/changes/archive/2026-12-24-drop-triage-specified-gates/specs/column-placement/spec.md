## ADDED Requirements

### Requirement: Ready and To Do follow Ready criteria

A card MUST be eligible for `ready` only when every direct child is Done or Archived and `resourceWait` is absent. Grandchildren MUST NOT count. When a card in `ready` fails either criterion, the board MUST move it to `todo`. When a card in `todo` meets both criteria, the board MUST move it to `ready`. `triageSpecified`, parent status, project, dispatcher slots, and `scheduledAtIso` MUST NOT decide this placement. Cards in `triage`, `running`, `blocked`, `review`, `done`, and `archived` MUST NOT be moved by this rule.

#### Scenario: Ready card with an open child returns to To Do

- **WHEN** a card in `ready` gains an unfinished direct child
- **THEN** the card `columnId` becomes `todo`

#### Scenario: To Do leaf without a wait enters Ready

- **WHEN** a card in `todo` has no unfinished direct children and no `resourceWait`
- **THEN** the card `columnId` becomes `ready`

#### Scenario: Missing project keeps a Ready leaf in Ready

- **WHEN** a card in `ready` has no unfinished direct children, no `resourceWait`, and no `assigneeProjectId`
- **THEN** the card stays in `ready`
