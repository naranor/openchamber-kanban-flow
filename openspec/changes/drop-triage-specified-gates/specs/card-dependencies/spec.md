## MODIFIED Requirements

### Requirement: Ready promotion honors column placement

A `todo` card MUST move to `ready` when every direct child is Done or Archived and `resourceWait` is absent. A `ready` card MUST move to `todo` when it has an unfinished direct child or `resourceWait`. `triageSpecified`, parent status, and project MUST NOT change that placement. `unblockCard` MUST land in `triage`. Parent close, parent reopen, link, unlink, or `deleteCard` MUST NOT move a child merely because the parent column changed. Missing `triageSpecified` MUST NOT block promotion of a `todo` card that meets the Ready criteria.

#### Scenario: Unfinished grandchild blocks promotion

- **WHEN** a parent moves to `done` and its direct child is in `todo` and that child has its own direct child in `todo`
- **THEN** the direct child stays in `todo`

#### Scenario: Specified leaf is promoted

- **WHEN** a `todo` leaf with `triageSpecified: true` has no unfinished direct children and no `resourceWait`
- **THEN** that child moves to `ready`

#### Scenario: Unspecified child is not promoted

- **WHEN** a `todo` leaf without `triageSpecified` has no unfinished direct children and no `resourceWait`
- **THEN** that child moves to `ready`

#### Scenario: Decomposed parent join ignores the marker

- **WHEN** every direct child of a decomposed parent in `todo` without `triageSpecified` is Done or Archived, and that parent has no `resourceWait`
- **THEN** the parent moves to `ready`

#### Scenario: Ready parent returns to To Do when a child reopens

- **WHEN** a `ready` card has a direct child that leaves Done or Archived
- **THEN** the parent moves to `todo`
