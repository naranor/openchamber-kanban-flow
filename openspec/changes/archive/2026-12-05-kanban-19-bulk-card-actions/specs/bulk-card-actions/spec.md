## ADDED Requirements

### Requirement: Card multi-select checkboxes and bulk bar

Both panel and page MUST mount a selection checkbox on each painted card from `visibleCardsInColumn` and a bulk action bar whenever the in-memory selection set is non-empty. Checkbox activation MUST `stopPropagation` so it does not open card detail. Selection MUST NOT be persisted across board switch or surface dispose. A Clear control on the bar MUST empty the selection. After a successful `deleteCard` for id `I`, the surface MUST remove `I` from selection without clearing other selected ids.

The bar MUST offer: change status, archive, change project, delete. Exact refuse strings for whole-action refuses before any apply:

- target `review`: `Use card detail to request or move to review`
- target `running`: `Start and dispatcher own running`

#### Scenario: Checkbox does not open detail

- **WHEN** the user activates the checkbox on a painted card
- **THEN** selection toggles for that card id and the detail panel does not open

#### Scenario: Bulk bar appears when selection non-empty

- **WHEN** at least one card id is selected
- **THEN** the bulk bar is visible with status, archive, project, and delete actions

#### Scenario: Successful delete drops only that id

- **WHEN** ids `a` and `b` are selected and `deleteCard` for `a` succeeds
- **THEN** selection contains `b` and not `a`

---

### Requirement: Bulk apply scope visibility and failure list

At the start of each bulk action the surface MUST freeze `targets = selection ∩ currently visible card ids`. Every selected id not in `targets` MUST be appended to the failure list with message `Hidden by filters` and MUST NOT be applied. When any selected id is hidden, the bar MUST show `N selected (M hidden)` with `N` = selection size and `M` = hidden count. Mid-batch MUST NOT enlarge `targets` if filters later reveal other selected ids.

The failure list MUST be `{ cardId, message }[]` shown on the bar. An error on one card MUST NOT roll back earlier successful applies in the same batch. Mid-batch foreign `board-changed` MUST NOT abort the remaining frozen targets; each step uses `applyAndSave` against the latest document; a missing card MUST surface the living `Card not found: <id>` message. After each successful step the surface MUST `renderBoard` with the outcome board so detail closes when the card is gone.

#### Scenario: Hidden selected ids fail without apply

- **WHEN** ids `a` (visible) and `b` (hidden by filters) are selected and the user archives
- **THEN** `a` is applied, `b` is listed with `Hidden by filters`, no apply runs for `b`, and the bar shows `2 selected (1 hidden)`

#### Scenario: Partial success keeps earlier applies

- **WHEN** bulk move applies successfully to `p` then fails open-parent gate on `c`
- **THEN** `p` remains moved and the failure list includes `c` with the living open-parent message

#### Scenario: Mid-batch missing card continues

- **WHEN** frozen targets include `a` then `b` and after `a` succeeds the latest document no longer has `b`
- **THEN** the failure list includes `b` with living `Card not found: b` and earlier successes stay

#### Scenario: Selection cleared on board switch

- **WHEN** cards are selected and the user switches boards
- **THEN** the selection set is empty on the newly painted board

---

### Requirement: Bulk status archive block done matrix

Bulk status MUST reuse living intercepts for the chosen target:

- `triage` / `todo` / `ready`: sequential `moveCard` in parent-first order among frozen targets (ties = `board.tasks` order)
- `archived`: one move-confirm for the batch, then sequential `moveCard` to `archived` in parent-first order
- `done`: sequential per-card complete prompts and `completeCard`; if a trimmed summary equals any summary already successfully applied earlier in this bulk-done batch, that card MUST be refused before its apply with exact message `Cannot complete multiple cards with the same summary` (earlier successes stay)
- `blocked`: one shared block prompt collecting `blockType` and `reason`, then sequential `blockCard`
- `review` / `running`: whole-action refuse with the exact strings above (zero applies)

Source cards in `blocked` MUST NOT be moved by generic bulk status (detail owns unblock). Move bulk MUST detect a dependency cycle among frozen targets and, on cycle, perform zero applies and add one failure row per frozen target id with exact message `Cannot bulk-move cards that form a dependency cycle`. Open-parent gate failures MUST continue remaining targets.

#### Scenario: Parent-first bulk move

- **WHEN** visible selected parent `p` and child `c` are bulk-moved to `todo`
- **THEN** `p` is applied before `c`

#### Scenario: Cycle refuses all moves

- **WHEN** frozen targets form a parentIds cycle and the user bulk-moves to `todo`
- **THEN** zero applies occur and each frozen target id is listed with `Cannot bulk-move cards that form a dependency cycle`

#### Scenario: Shared summary refuse on second complete

- **WHEN** bulk-done successfully completes card `a` with summary `Same` then the user enters `Same` for card `b`
- **THEN** `b` is refused with `Cannot complete multiple cards with the same summary` and `a` stays done

#### Scenario: Review target refused

- **WHEN** the bulk status picker targets `review`
- **THEN** zero applies occur and the bar shows `Use card detail to request or move to review`

#### Scenario: Running target refused

- **WHEN** the bulk status picker targets `running`
- **THEN** zero applies occur and the bar shows `Start and dispatcher own running`

#### Scenario: Blocked source listed on bulk status

- **WHEN** a frozen target is `blocked` and bulk status targets `todo`
- **THEN** that id is listed with `Unblock from card detail first` and is not moved

---

### Requirement: Bulk reassign and delete confirms

Bulk change project MUST take one project pick and apply sequential `setCardAssignee` in `board.tasks` order among frozen targets. Bulk clear assignee MUST, for each frozen target in `tasks` order: if the card has no assignee, append failure `Already unassigned` without apply; otherwise `clearCardAssignee`. Open-attempt clear failures MUST use the living domain message and continue.

Bulk delete MUST show one confirmation naming the count of frozen targets, then sequential `deleteCard` in `tasks` order among frozen targets.

#### Scenario: One project applied to all visible targets

- **WHEN** frozen targets `a` then `b` in tasks order and the user picks project `p1`
- **THEN** `setCardAssignee` runs for `a` then `b` with `p1`

#### Scenario: Delete requires one confirm then sequential deleteCard

- **WHEN** the user confirms bulk delete for two frozen targets
- **THEN** exactly two `deleteCard` applies run in tasks order after one confirm
