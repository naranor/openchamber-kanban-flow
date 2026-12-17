## ADDED Requirements

### Requirement: Decomposed parent does not block its marked children

The domain MUST export `blockingOpenParentsOf(board, cardId)`. It MUST return `openParentsOf(board, cardId)` excluding any parent whose `triageDecomposedChildIds` includes `cardId`. `openParentsOf` MUST still return every open direct parent.

These gates MUST use `blockingOpenParentsOf` instead of `openParentsOf`: `validateCardReadyToStart`, `listDispatchClaimCandidates`, the move gate into `done` and `review`, unlink promotion from `todo` to `ready`, parent-close cascade promotion from `todo` to `ready`, dispatcher `readyEligible`, and the `open_parent` idle reason. Link demotion of a `ready` child to `todo` MUST NOT demote when the newly linked parent lists that child in `triageDecomposedChildIds`. Every other open parent MUST keep the living block.

`expandDecomposeTriageCard` MUST still create each child in `todo`, link the validated edges, and set `triageDecomposedChildIds` on the parent before moving the parent to `todo`. After that marker is set, and before the parent leaves `triage`, each new child whose `blockingOpenParentsOf` is empty and whose `columnPlacementTargets` include `ready` MUST be moved to `ready`. A child that still has a blocking open parent MUST stay in `todo`.

#### Scenario: Marked child starts while the parent is in todo

- **WHEN** parent `p` is in `todo` with `triageDecomposedChildIds: ['c']` and `c` is `ready` with `parentIds: ['p']` and a project
- **THEN** `blockingOpenParentsOf` for `c` is empty and `validateCardReadyToStart` does not throw `Cannot start card while direct parents are open`

#### Scenario: A real open parent still blocks

- **WHEN** child `c` has `parentIds: ['p','q']`, `p` lists `c` in `triageDecomposedChildIds` and is in `todo`, and `q` is in `todo` and does not list `c`
- **THEN** `blockingOpenParentsOf` for `c` is `[q]` and start fails with the open-parent message naming `q`

#### Scenario: Decompose moves unblocked children to ready

- **WHEN** decompose creates three children that link only to the triage parent
- **THEN** those three children are in `ready` and the parent is in `todo` with `triageDecomposedChildIds` of those three ids

#### Scenario: Sibling link stays in todo

- **WHEN** decompose creates child `a` linked to the triage parent and child `b` linked to the triage parent and to `a`
- **THEN** `b` stays in `todo` and `a` stays in `todo` because `b` is still an open direct child of `a`

### Requirement: Decomposed parent joins to ready when children close

When a card moves into a closed column (`done` or `archived`), every parent that has `triageDecomposedChildIds` set, is in `todo`, lists that card among its direct children, and whose every direct child is then in a closed column, MUST move to `ready` in the same command. The journal MUST append `card.moved` for that parent with `cascade: true`, `fromColumnId: 'todo'`, and `toColumnId: 'ready'`. A parent that is not in `todo`, or that still has an open direct child, MUST stay put. The parent MUST NOT move to `done` in that command.

#### Scenario: Last child done moves the parent to ready

- **WHEN** parent `p` is in `todo` with three direct children all listed in `triageDecomposedChildIds` and the last of those children moves to `done`
- **THEN** `p` is in `ready` and the events include a cascade move of `p` from `todo` to `ready`

#### Scenario: An earlier child close leaves the parent in todo

- **WHEN** one of three children moves to `done` and another child is still in `ready`
- **THEN** the parent stays in `todo`

#### Scenario: Completing the joined parent reaches done

- **WHEN** the joined parent is in `ready` and `completeCard` runs with a non-blank summary
- **THEN** the parent is in `done` with that completion summary
