## ADDED Requirements

### Requirement: Agent link and unlink use living commands

`kanban_link` MUST apply `linkCardParent` and `kanban_unlink` MUST apply `unlinkCardParent` for the given `childId` and `parentId` on the required `boardSlug`. They MUST NOT implement a second column policy. Living demotion of a `ready` child to `todo` when the new parent is open, and living promotion on unlink, stay in those domain functions. The graph command `createCardGraph` MUST NOT call `linkCardParent`. A blank `childId` or `parentId` MUST return error content and MUST NOT apply.

#### Scenario: Link demotes a ready child

- **WHEN** `kanban_link` links a `ready` child to a parent whose column is `todo`
- **THEN** the child is stored as `todo` with that parent id, which is the living `linkCardParent` result

#### Scenario: Unlink of a missing edge is the domain error

- **WHEN** `kanban_unlink` names a parent id that is not on the child
- **THEN** the tool content is `Parent link not found: <parentId>` and the board is unchanged

#### Scenario: Graph create does not use link demotion

- **WHEN** `createCardGraph` inserts a `todo` child whose parent node is `ready`
- **THEN** the child stays `todo` because that was the requested column, and `linkCardParent` is not called
