## MODIFIED Requirements

### Requirement: kanban_move tool column gate

`kanban_move` MUST accept `{ cardId, columnId }`. It MUST reject `done` naming `kanban_complete`, `blocked` naming `kanban_block`, `archived` as unavailable via this tool, and `review` naming `kanban_request_review`, with no apply. A blocked source MUST apply `moveCard` to `triage` and MUST reject every other target naming `kanban_unblock`. Any other column MUST apply `moveCard` and MUST return a `column-placement` refusal without persisting. This gate MUST NOT apply to raw human `moveCard`.

#### Scenario: Move to done is rejected naming kanban_complete

- **WHEN** `kanban_move` targets `done`
- **THEN** the tool error content names `kanban_complete` and no apply request is sent

#### Scenario: Move to blocked or archived points to slice 14

- **WHEN** `kanban_move` targets `blocked` from a non-blocked column, targets `archived`, or runs for a card already in `blocked` targeting `ready`
- **THEN** `blocked` names `kanban_block`, a blocked source targeting `ready` names `kanban_unblock`, `archived` states the move is not available via this tool, and no apply request is sent

#### Scenario: Move to blocked names kanban_block

- **WHEN** `kanban_move` targets `blocked` from a non-blocked source column
- **THEN** the tool error content names `kanban_block` and no apply request is sent

#### Scenario: Move while source is blocked names kanban_unblock

- **WHEN** `kanban_move` runs for a card in `blocked` targeting `ready`
- **THEN** the tool error content names `kanban_unblock` and no apply request is sent

#### Scenario: Blocked source to Triage applies moveCard

- **WHEN** `kanban_move` runs for a card in `blocked` targeting `triage`
- **THEN** the service applies `moveCard` to `triage`

#### Scenario: Move to archived is permanently rejected

- **WHEN** `kanban_move` targets `archived`
- **THEN** the tool error content states the move is not available via this tool and no apply request is sent

#### Scenario: Agent move to review is rejected

- **WHEN** `kanban_move` targets `review`
- **THEN** it names `kanban_request_review` and sends no apply request

#### Scenario: Move to an allowed column applies moveCard

- **WHEN** `kanban_move` targets `todo` for an existing card not in `blocked` and `column-placement` allows `todo`
- **THEN** the service applies `moveCard` and persists the status change

#### Scenario: Placement refusal is the domain message

- **WHEN** `kanban_move` targets `ready` for a specified `todo` card whose direct child `b` titled `Beta` is in `todo`
- **THEN** the tool error content is `Cannot move card to Ready while direct children are not Done: "Beta" (b)` and the board is unchanged
