# bulk-card-actions Specification

## Purpose

Multi-select checkboxes and bulk action bar on panel and page for status, archive, project, and delete with sequential partial-success apply, freeze of `selection ∩ visible`, living command routing, and exact refuse strings for shared-summary, cycles, review/running targets, and hidden filters.

## Requirements

### Requirement: Card multi-select checkboxes and bulk bar

Both panel and page MUST mount a selection checkbox on each painted card from `visibleCardsInColumn` and a bulk action bar whenever the in-memory selection set is non-empty. Checkbox activation MUST `stopPropagation` so it does not open card detail. Selection MUST NOT be persisted across board switch or surface dispose. A Clear control on the bar MUST empty the selection. After a successful `deleteCard` for id `I`, the surface MUST remove `I` from selection without clearing other selected ids.

The bar MUST offer: change status, archive, change project, delete. Change status and change project MUST NOT use `window.prompt`. Change status MUST open `div.board-bulk-panel` titled «Move selected cards» with a labeled column `<select>` (placeholder «Choose column») and Cancel; choosing a column applies. Change project MUST open `div.board-bulk-panel` titled «Change project» with a labeled project `<select>` (including a clear-project option) and Cancel. Bulk complete and bulk block MUST collect summary / block type+reason in titled labeled panels inside that bulk panel (not browser prompts). Exact refuse strings for whole-action refuses before any apply:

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

- **WHEN** bulk move applies successfully to `p` then fails placement on `c` (unfinished direct children)
- **THEN** `p` remains moved and the failure list includes `c` with the living Ready-children message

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

Bulk delete MUST show one confirmation naming the frozen targets, then exactly one `deleteCards` apply whose `ids` are the frozen target ids (not N×`deleteCard`).

#### Scenario: One project applied to all visible targets

- **WHEN** frozen targets `a` then `b` in tasks order and the user picks project `p1`
- **THEN** `setCardAssignee` runs for `a` then `b` with `p1`

#### Scenario: Delete requires one confirm then sequential deleteCard

- **WHEN** the user confirms bulk delete for two frozen targets
- **THEN** exactly one `deleteCards` apply runs with those two ids after one confirm (no sequential per-card `deleteCard`)

#### Scenario: Delete requires one confirm then one deleteCards

- **WHEN** the user confirms bulk delete for two frozen targets
- **THEN** exactly one `deleteCards` apply runs with those two ids after one confirm

### Requirement: Bulk delete uses shared attachment GC

Bulk delete MUST call a single `deleteCards` apply. That apply MUST run the shared service attachment GC from `card-attachments` / `board-service` over the union of removed cards’ attachments. An optional `gcWarning` on success MUST NOT add a bulk failure and MUST NOT roll back the batch. A failed `deleteCards` MUST leave the board unchanged and list a bulk failure (batch-level message).

#### Scenario: Partial bulk delete keeps earlier GC

- **WHEN** bulk delete’s single `deleteCards` apply succeeds and orphans attachment files for the removed cards
- **THEN** those files are gone or warned via `gcWarning`, and there is no half-applied board state from sequential deletes

#### Scenario: Failed batch leaves all cards

- **WHEN** bulk delete’s `deleteCards` apply fails
- **THEN** every frozen target still exists and the failure list is non-empty

#### Scenario: gcWarning is not a bulk failure

- **WHEN** `deleteCards` returns success with `gcWarning`
- **THEN** no id is listed on the failure list

### Requirement: Bulk survivors keep runtime pin

Bulk status/archive/reassign survivors MUST keep `skills`, `model`, and `modelProvider` when present. `deleteCard` MUST remove the card including its pin fields with the living delete cascade.

#### Scenario: Bulk reassign keeps pin

- **WHEN** a selected card with `skills: ['a']` is bulk-reassigned to another project
- **THEN** the card still has `skills: ['a']`

### Requirement: Bulk survivors keep goal fields

Bulk status/archive/reassign survivors MUST preserve goal fields. Delete MUST remove the card including goal fields. Bulk moves into `done`/`review` MUST honor the goal match gate per card.

#### Scenario: Bulk reassign preserves goal

- **WHEN** bulk reassign runs on a selected goal card
- **THEN** the survivor still has its goal fields

### Requirement: Bulk done uses gated completeCard

Bulk status change to `done` MUST continue to apply per-card `completeCard` (not `moveCard`). Each card with a PR contract or bind MUST be gated individually. Failure on one contracted card MUST NOT roll back earlier successful completes in the batch, matching existing bulk error isolation.

#### Scenario: One contracted failure does not undo prior completes

- **WHEN** bulk done includes an ungated local card that succeeds and a contracted card that the port rejects
- **THEN** the local card is in `done` and the contracted card remains out of `done` with a rejection event

### Requirement: Bulk bar and panels use shared action language

Bulk bar action buttons and `div.board-bulk-panel` Confirm/apply vs Cancel controls MUST use the shared primary/secondary language from `surface-form-chrome`. `@media (pointer: coarse)` MUST give bulk primary actions at least `min-height: 2.75rem` consistent with other board controls. Action set, refuse strings, and panel titles MUST remain unchanged.

#### Scenario: Bulk cancel is secondary

- **WHEN** Change status opens the bulk panel
- **THEN** Cancel is secondary and choosing a column still applies as today

### Requirement: Clear selection is the exit control

The bulk bar control that only empties the selection and exits select mode MUST be labeled `Clear selection`. That control MUST use the secondary ghost treatment. It MUST NOT be labeled `Done`. Status, archive, project, and delete actions MUST remain available. Exact refuse strings and bulk panel titles MUST remain the living strings.

#### Scenario: Selection exit reads Clear selection

- **WHEN** the bulk bar is visible
- **THEN** a `Clear selection` control is shown and no bar control is labeled `Done`

#### Scenario: Clear selection empties the set

- **WHEN** the user activates `Clear selection`
- **THEN** the selection set is empty and the bar no longer offers status, archive, project, or delete

---

### Requirement: Bulk bar has one primary and a destructive delete

`Change status` MUST be the only primary action on the bulk bar. `Archive` and `Change project` MUST use the secondary ghost treatment. `Delete` MUST use a destructive treatment that is distinct from the `Change status` primary accent and MUST use only host `--oc-*` tokens. Domain apply order MUST stay unchanged.

#### Scenario: Only Change status is primary

- **WHEN** the bulk bar is visible with a non-empty selection
- **THEN** `Change status` is primary and `Delete` is not primary

---

### Requirement: Bulk status chooser omits running and review

The bulk column `<select>` MUST omit `running` and `review`. If a status apply is still invoked for `running` or `review`, the surface MUST refuse the whole action with the living strings `Start and dispatcher own running` and `Use card detail to request or move to review` and MUST perform zero applies.

#### Scenario: Chooser has no running or review option

- **WHEN** Change status opens the bulk panel
- **THEN** the column select options do not include Running or Review

#### Scenario: Programmatic review target still refuses

- **WHEN** a bulk status apply targets `review`
- **THEN** zero applies occur and the bar shows `Use card detail to request or move to review`

---

### Requirement: Bulk archive and delete use named chrome confirms

Bulk archive and bulk delete MUST use the `surface-form-chrome` confirm dialog and MUST NOT call `window.confirm`. The body MUST list the titles of the frozen targets. Delete MUST state that deletion cannot be undone and MUST use the destructive primary. Archive MUST state that archived cards can be restored and MUST NOT use the delete destructive primary. Cancel MUST NOT apply. After confirm, living sequential apply MUST remain.

#### Scenario: Delete names the cards

- **WHEN** frozen targets have titles `Alpha` and `Beta` and the user starts bulk delete
- **THEN** the confirm dialog lists `Alpha` and `Beta` and states that deletion cannot be undone

#### Scenario: Archive cancel applies nothing

- **WHEN** the user cancels the bulk archive confirm
- **THEN** no `moveCard` to `archived` runs

---

### Requirement: Bulk drafts survive unrelated paint

Open bulk panels and their complete or block drafts MUST live in renderer state. An unrelated paint MUST keep those drafts while the bulk panel subject cards still exist. The panel MUST NOT be wiped solely by `removeBoardBody`.

#### Scenario: Bulk summary draft survives paint

- **WHEN** a bulk complete summary draft is non-empty and an unrelated paint runs
- **THEN** the bulk complete panel stays open and the summary text is unchanged

---

### Requirement: Bulk validation is inline

Missing summary, shared-summary refusal, missing block reason, and whole-action refuse text MUST render in the bulk panel or bar with `role="alert"`. Those paths MUST NOT call `window.alert`. The living exact strings MUST remain, including `Cannot complete multiple cards with the same summary`, `Block reason is required`, `Summary required for <title>`, `Hidden by filters`, and the running and review refuse strings.

#### Scenario: Missing summary is an alert in the panel

- **WHEN** bulk complete is confirmed with a blank summary for a card titled `Alpha`
- **THEN** the panel shows an alert containing `Summary required for Alpha` and `window.alert` is not called

#### Scenario: Shared summary stays inline

- **WHEN** a second bulk complete reuses a summary already applied in that batch
- **THEN** the alert shows `Cannot complete multiple cards with the same summary` and earlier successes stay

### Requirement: Bulk status change applies on explicit confirm

Choosing a target column in the bulk Change status panel MUST NOT apply the move by itself. Apply MUST run only when the user activates an explicit primary control (for example Apply or Change status). Done and Blocked gates MUST still open their living prompts instead of a silent apply.

#### Scenario: Selecting a column does not move yet

- **WHEN** the user opens Change status and picks Ready in the select
- **THEN** no bulk move apply runs until they activate the explicit apply control

---

### Requirement: Bulk panel is named for assistive tech

When the bulk complete or bulk block panel is open, that panel MUST expose an accessible name (`role="dialog"` with `aria-labelledby` or `aria-label`, or a labeled region) and focus MUST move into the panel when it opens.

#### Scenario: Bulk complete panel is named

- **WHEN** the bulk complete panel opens
- **THEN** it has an accessible name and focus is inside the panel

---

### Requirement: Select cards pressed copy is honest

While select mode is on, the Select cards control MUST NOT show a loading ellipsis such as `Selecting…` as if a request were in flight. It MUST show a pressed/on label such as `Selecting cards` or `Done selecting` and keep `aria-pressed="true"`.

#### Scenario: Pressed label without busy ellipsis

- **WHEN** select mode is on and no bulk request is in flight
- **THEN** the control text is not `Selecting…`

---

### Requirement: Column header select-all for visible cards

Whenever per-card bulk checkboxes are shown (`select` mode on or the in-memory selection set is non-empty), both panel and page MUST mount a select-all control on each visible column header (`.board-column-header`) for that column. The control MUST be an `input[type=checkbox]` with class `board-column-select-all` and an accessible name that includes the column title (for example `Select all cards in Ready`).

The control MUST operate only on ids from `visibleCardsInColumn(board, columnId)` for that column:

- When every visible card in the column is already selected, activating the control MUST remove those visible ids from the selection and MUST NOT clear selected ids that belong to other columns.
- Otherwise activating the control MUST add every visible id in that column to the selection (additive with other columns).
- Cards in the column that are hidden by filters MUST NOT be added or removed by this control.
- When the column has zero visible cards, the control MUST be omitted or disabled so it cannot change selection.

Checked state MUST reflect selection of visible cards in that column: checked when all visible ids are selected; unchecked when none are; indeterminate when some but not all are. Activating the checkbox MUST `stopPropagation` so it does not open create/move UI. After the selection change the surface MUST re-paint so per-card checkboxes and the bulk bar stay consistent.

#### Scenario: Select all visible cards in one column

- **WHEN** select mode is on, Ready has visible cards `a` and `b`, and the user activates the Ready column select-all control while neither id is selected
- **THEN** selection contains `a` and `b`

#### Scenario: Clear only that column’s visible selection

- **WHEN** selection contains Ready cards `a` and `b` and Todo card `c`, all of Ready’s visible cards are selected, and the user activates the Ready select-all control
- **THEN** selection contains `c` and does not contain `a` or `b`

#### Scenario: Hidden cards stay out of select-all

- **WHEN** Ready has visible `a` and filter-hidden `b`, and the user activates Ready select-all
- **THEN** selection contains `a` and does not contain `b`

#### Scenario: Partial column shows indeterminate

- **WHEN** Ready has visible `a` and `b`, only `a` is selected, and bulk checkboxes are shown
- **THEN** the Ready select-all control is indeterminate (not fully checked)

#### Scenario: Empty visible column does not select

- **WHEN** a column has zero visible cards and bulk checkboxes are shown
- **THEN** that column’s select-all control is omitted or disabled and selection is unchanged by it

