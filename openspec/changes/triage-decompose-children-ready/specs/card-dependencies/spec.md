## MODIFIED Requirements

### Requirement: Uniform parent-child gates

Direct parent column or status MUST NOT gate child start (`validateCardReadyToStart`, `startCardSession`, dispatcher claim), child `requestReview`, child moves to `done` or `review`, or `listDispatchClaimCandidates` / `readyEligible` / dispatch idle reasons. `openParentsOf` MUST remain a query helper for prompts and UI and MUST NOT throw or filter claim candidates.

A card MUST NOT enter `ready` when it has unfinished direct children (any direct child not in `done` or `archived`). `validateCardReadyToStart`, public `moveCard` to `ready`, `rejectReview` to `ready`, `unblockCard` when the computed destination is `ready`, and `column-placement` MUST enforce this with message `Cannot move card to Ready while direct children are not Done: …` naming each unfinished child.

`expandDecomposeTriageCard` MUST create each child in `todo`, link validated edges via `linkCardParent`, set `triageDecomposedChildIds` on the triage parent to every created child id, and set `triageDecomposedChildIds` on each created child that has at least one direct child among the created children to those direct child ids only. It MUST then append explicit `moveCard` to `ready` for each created child that has no direct child among the created children and whose `columnPlacementTargets` include `ready`. Open triage or epic parents MUST NOT keep those children in `todo`. A child-child edge MUST NOT keep the dependent child in `todo` when that dependent child has no unfinished direct children. A created child that still has an unfinished direct child MUST stay in `todo`.

#### Scenario: Child in ready starts while parent is in todo

- **WHEN** parent `p` is in `todo` with `triageDecomposedChildIds: ['c']` and child `c` is in `ready` with `parentIds: ['p']`, a project, and no unfinished direct children
- **THEN** `validateCardReadyToStart` succeeds and does not consult `openParentsOf`

#### Scenario: Parent with open child cannot enter ready

- **WHEN** parent `p` is in `todo` with a direct child in `ready` and `moveCard` targets `ready` for `p`
- **THEN** it throws `Cannot move card to Ready while direct children are not Done: …` naming that child

#### Scenario: Decompose moves leaf children to ready

- **WHEN** decompose creates three children that link only to the triage parent
- **THEN** those three children are in `ready`, the parent is in `todo` with `triageDecomposedChildIds` of those three ids, and each child may start while the parent remains open

#### Scenario: Sibling link stays in todo

- **WHEN** decompose creates child `a` linked to the triage parent and child `b` linked to the triage parent and to `a`
- **THEN** `b` is in `ready`, `a` stays in `todo` with `triageDecomposedChildIds` listing `b`, and the triage parent is in `todo` with `triageDecomposedChildIds` listing `a` and `b`

#### Scenario: Nested leaf enters ready and its parent stays in todo

- **WHEN** decompose creates child `a` linked to the triage parent and child `b` linked to the triage parent and to `a`
- **THEN** `b` is in `ready`, `a` is in `todo` with `triageDecomposedChildIds` listing `b`, and the triage parent is in `todo` with `triageDecomposedChildIds` listing `a` and `b`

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

#### Scenario: Nested decompose parent joins when its leaf closes

- **WHEN** decompose left child `a` in `todo` with `triageDecomposedChildIds` listing `b`, child `b` in `ready`, and the triage parent in `todo`, and `b` then moves to `done`
- **THEN** `a` moves to `ready` with a cascade `card.moved` from `todo` to `ready`, and the triage parent stays in `todo` because `a` is not closed
