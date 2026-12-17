## MODIFIED Requirements

### Requirement: Ready promotion honors column placement

A direct child MUST be moved to `ready` by parent-close cascade, unlink promotion, or `deleteCard` promotion only when `columnPlacementTargets` for that child includes `ready`. Otherwise the child column MUST stay unchanged. Demotion from `ready` to `todo` when a parent reopens MUST stay as it is today. Missing `triageSpecified` MUST NOT by itself block promotion when Ready is in the placement targets.

#### Scenario: Unfinished grandchild blocks promotion

- **WHEN** a parent moves to `done` and its direct child is in `todo` with `triageSpecified: true` and that child has its own direct child in `todo`
- **THEN** the direct child stays in `todo`

#### Scenario: Specified leaf is promoted

- **WHEN** a parent moves to `done` and its direct child is a specified leaf in `todo`
- **THEN** that child moves to `ready`

#### Scenario: Unmarked leaf is promoted when Ready is allowed

- **WHEN** a parent moves to `done` and its direct child is in `todo` without `triageSpecified` and with no unfinished direct children of its own
- **THEN** that child moves to `ready`
