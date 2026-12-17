## ADDED Requirements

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
