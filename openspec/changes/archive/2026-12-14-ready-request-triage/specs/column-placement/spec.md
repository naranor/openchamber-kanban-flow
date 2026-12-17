## MODIFIED Requirements

### Requirement: Column placement predicates

The domain MUST export `columnPlacementTargets(board, cardId)`. A missing id MUST throw `Card not found: <id>` and MUST NOT mutate the board. `activeError` MUST mean column `blocked` with `blockType` or `blockReason` set. `requiresReview` MUST mean column `review`. An unfinished direct child MUST be a `childCardsOf` result outside `done` and `archived`. Grandchildren MUST NOT count. Missing `triageSpecified` MUST NOT be a placement predicate that forces Triage-only targets when `columnId !== 'triage'`.

#### Scenario: Missing card

- **WHEN** `columnPlacementTargets` runs with an unknown id
- **THEN** it throws `Card not found: <id>` and the board is unchanged

---

### Requirement: Placement target rows

`columnPlacementTargets` MUST return the first matching row in `BOARD_COLUMNS` order and MUST NOT insert the current column. When `columnId === 'triage'`, the list MUST be empty (no public exit), including cards with `triageSpecified: true`. `activeError` and `requiresReview` MUST return `triage` only. An unfinished direct child MUST return `triage` from `todo` and `todo` from any other column. Any other card with `columnId !== 'triage'` MUST return the free set named by the scenarios whether or not `triageSpecified` is set. Same-column refusal MUST still win on the current column.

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

---

### Requirement: Public moveCard placement refusals

Public `moveCard` MUST refuse a target outside `columnPlacementTargets` after the same-column check and before the open-parent gate, and MUST leave the board unchanged. `moveCardInternal` MUST NOT run this check. The refusal message MUST be the first matching scenario message below. The Ready children message MUST win over the review and To Do messages. Public leave from `triage` MUST throw `Card requires triage`.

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

#### Scenario: Review raw-moves only to Triage

- **WHEN** a specified card in `review` with no children is moved to `todo`, and in a second call to `triage`
- **THEN** the first call throws `Card requires review` and the second call sets `columnId` to `triage`

#### Scenario: Placement runs before the open-parent gate for blocked-style rows

- **WHEN** a card in `review` with an open direct parent is moved to `done`
- **THEN** the error is `Card requires review`, not the open-parent Done error

#### Scenario: Open-parent gate still runs when placement allows Done

- **WHEN** a specified card with no children and an open direct parent titled `Parent` id `p` is moved to `done`
- **THEN** the error is `Cannot move card to Done while direct parents are open: "Parent" (p)`
