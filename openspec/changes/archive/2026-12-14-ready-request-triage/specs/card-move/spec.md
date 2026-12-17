## ADDED Requirements

### Requirement: Public leave from Triage is refused

Public `moveCard` MUST refuse every target while the card’s `columnId` is `triage`, including when `triageSpecified` is `true`, with error `Card requires triage` and no mutation. Specify/Decompose composites MAY still move the card via internal paths that do not use public placement enforcement the same way, per living triage orchestration.

#### Scenario: Marked triage card cannot move to Ready

- **WHEN** a `triage` card with `triageSpecified: true` is moved to `ready` via public `moveCard`
- **THEN** it throws `Card requires triage` and stays in `triage`

#### Scenario: Unmarked triage card cannot move to To Do

- **WHEN** a `triage` card without `triageSpecified` is moved to `todo` via public `moveCard`
- **THEN** it throws `Card requires triage` and stays in `triage`
