# column-placement Specification

## Purpose

TBD

## Requirements

### Requirement: Column placement predicates

The domain MUST export `columnPlacementTargets(board, cardId)`. A missing id MUST throw `Card not found: <id>` and MUST NOT mutate the board. `activeError` MUST mean column `blocked` with `blockType` or `blockReason` set. `requiresReview` MUST mean column `review`. An unfinished direct child MUST be a `childCardsOf` result outside `done` and `archived`. Grandchildren MUST NOT count. Missing `triageSpecified` MUST NOT be a placement predicate that forces Triage-only targets when `columnId !== 'triage'`.

#### Scenario: Missing card

- **WHEN** `columnPlacementTargets` runs with an unknown id
- **THEN** it throws `Card not found: <id>` and the board is unchanged

### Requirement: Placement target rows

`columnPlacementTargets` MUST return the first matching row in `BOARD_COLUMNS` order and MUST NOT insert the current column. When `columnId === 'triage'`, the list MUST be empty (no public exit), including cards with `triageSpecified: true`. `activeError` MUST return `triage` only. `requiresReview` MUST return `triage`, `todo`, `ready` (only when there are no unfinished direct children), and `done`, in `BOARD_COLUMNS` order; public `moveCard` to those targets MUST still throw `Use approveReview or rejectReview to leave Review` so the UI can offer them without a raw exit. An unfinished direct child MUST return `triage` from `todo` and `todo` from any other column (except `requiresReview`, which keeps the review verdict set minus `ready`). Any other card with `columnId !== 'triage'` MUST return the free set named by the scenarios whether or not `triageSpecified` is set. Same-column refusal MUST still win on the current column.

#### Scenario: Specified leaf in To Do may enter Ready

- **WHEN** `columnPlacementTargets` runs for a `todo` card with `triageSpecified: true` and no direct children
- **THEN** the list is `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, `archived` in that order

#### Scenario: Unmarked leaf in To Do may enter Ready

- **WHEN** `columnPlacementTargets` runs for a `todo` card without `triageSpecified` and with no direct children
- **THEN** the list is `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, `archived` in that order

#### Scenario: Done and Archived free sets

- **WHEN** `columnPlacementTargets` runs for a specified leaf in `done`, and for a specified leaf in `archived`
- **THEN** the done list is `triage`, `todo`, `ready`, `archived` and the archived list is `todo`, `triage`, `ready`

#### Scenario: Unfinished children from To Do allow only Triage

- **WHEN** `columnPlacementTargets` runs for a `todo` card with `triageSpecified: true` and a direct child in `ready`
- **THEN** the list deep-equals `['triage']`

#### Scenario: Triage column has no public exits

- **WHEN** `columnPlacementTargets` runs for a `triage` card with or without `triageSpecified`
- **THEN** the list is empty

#### Scenario: Review offers verdict targets

- **WHEN** `columnPlacementTargets` runs for a `review` card with no unfinished direct children
- **THEN** the list is `triage`, `todo`, `ready`, `done` in that order

#### Scenario: Review hides Ready when a child is unfinished

- **WHEN** `columnPlacementTargets` runs for a `review` card with a direct child outside `done` and `archived`
- **THEN** the list is `triage`, `todo`, `done` and does not include `ready`

### Requirement: Public moveCard placement refusals

Public `moveCard` MUST refuse a target outside `columnPlacementTargets` after the same-column check and before any review-leave interception, and MUST leave the board unchanged. `moveCardInternal` MUST NOT run this check. The refusal message MUST be the first matching scenario message below. The Ready children message MUST win over the review and To Do messages. Public leave from `triage` MUST throw `Card requires triage`.

#### Scenario: Ready refused while a child is open

- **WHEN** a specified card in `todo` has direct children `b` titled `Beta` in `todo` and `a` titled `Alpha` in `done`, in that board order, and `moveCard` targets `ready`
- **THEN** it throws `Cannot move card to Ready while direct children are not Done: "Beta" (b)` and the card stays in `todo`

#### Scenario: Archived child does not block Ready

- **WHEN** a specified card in `todo` has one direct child in `archived` and `moveCard` targets `ready`
- **THEN** the move succeeds

#### Scenario: Quiet specified card leaves To Do only for Triage

- **WHEN** a specified card in `todo` has a direct child in `running` and `moveCard` targets `running`
- **THEN** it throws `Card belongs in To Do`

#### Scenario: Same card may move to Triage

- **WHEN** that same card `moveCard` targets `triage`
- **THEN** the card column becomes `triage`

#### Scenario: Active block leaves only to Triage

- **WHEN** a card in `blocked` with `blockReason: "wait"` is moved to `ready`, and in a second call to `triage`
- **THEN** the first call throws `Cannot move card out of Blocked until the error is resolved` and the second call sets `columnId` to `triage`, keeps `blockReason`, and omits `blockType`

#### Scenario: Unmarked card may enter Ready

- **WHEN** a `todo` card without `triageSpecified` and with no children is moved to `ready`
- **THEN** the move succeeds and `columnId` is `ready`

#### Scenario: Unmarked card may enter Triage

- **WHEN** that card is moved to `triage`
- **THEN** `columnId` becomes `triage`

#### Scenario: Card in Triage cannot raw-move out

- **WHEN** a `triage` card with or without `triageSpecified` is moved to `todo`
- **THEN** it throws `Card requires triage`

#### Scenario: Review raw-moves are refused for verdict targets

- **WHEN** a specified card in `review` with no children is moved to `todo`, `triage`, `ready`, or `done`
- **THEN** each call throws `Use approveReview or rejectReview to leave Review`

#### Scenario: Review leave refusal runs before placement messages

- **WHEN** a card in `review` with unfinished direct children is moved to `done`
- **THEN** the error is `Use approveReview or rejectReview to leave Review`

#### Scenario: Done move allowed with open parents when placement allows

- **WHEN** a specified leaf with no unfinished direct children and an open direct parent is moved to `done`
- **THEN** the move succeeds

### Requirement: Move UI uses placement targets

The Move control and drag MUST use `columnPlacementTargets` minus the current column, in `BOARD_COLUMNS` order, plus `blocked` when the source is not `done`, `archived`, or `blocked`. The renderer MUST NOT keep a second matrix. An empty list MUST omit `div.card-detail-move`. A drag onto an omitted column MUST NOT call `onMoveCard`. Triage on an active block MUST call `onMoveCard` to `triage`. Done, Blocked, and Running→Review MUST keep their prompts when that id is offered.

#### Scenario: To Do with an open child offers only Triage and Blocked

- **WHEN** the detail panel is in view mode for a specified `todo` card with a direct child in `todo`
- **THEN** the Move options are `Triage` and `Blocked` in that order

#### Scenario: Illegal Ready drop does nothing

- **WHEN** that card is dropped on the Ready column
- **THEN** no move apply is requested

#### Scenario: Blocked card offers Triage

- **WHEN** the detail panel is open on a `blocked` card with `blockReason` set
- **THEN** the Move options include `Triage` and choosing it calls `onMoveCard` with `triage`

#### Scenario: Specified leaf offers Ready

- **WHEN** the detail panel is open on a specified `todo` card with no direct children
- **THEN** the Move options include `Ready`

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
