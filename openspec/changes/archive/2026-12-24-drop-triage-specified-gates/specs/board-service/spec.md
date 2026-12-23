## MODIFIED Requirements

### Requirement: APPLY_TYPES includes leaveTriageToTodo

`APPLY_TYPES` MUST include `leaveTriageToTodo` so the guest can finish specify and leave `triage`. `specifyTriageCard` alone MUST NOT leave triage. Authorized `POST /v1/apply` with `command.type === 'leaveTriageToTodo'` and input `{ id }` MUST inject `nowIso` and run the domain leave. After a successful leave the card MUST be in `ready` when every direct child is Done or Archived and `resourceWait` is absent, and MUST be in `todo` otherwise. A card not in triage MUST reject with the living domain error and MUST NOT write. Missing `triageSpecified` MUST NOT reject the leave. Missing project MUST NOT by itself place the card in `todo`.

#### Scenario: Guest leave after specify lands in todo

- **WHEN** `specifyTriageCard` succeeds then `leaveTriageToTodo` applies for the same card id, and that card has no unfinished direct children and no `resourceWait`
- **THEN** the card `columnId` is `ready` and `triageSpecified` remains true

#### Scenario: Leave without the marker succeeds

- **WHEN** `leaveTriageToTodo` applies for a card in `triage` without `triageSpecified`, and that card has no unfinished direct children and no `resourceWait`
- **THEN** the card `columnId` is `ready`

#### Scenario: Leave with an open child lands in To Do

- **WHEN** `leaveTriageToTodo` applies for a card in `triage` that has a direct child outside Done and Archived
- **THEN** the card `columnId` is `todo`
