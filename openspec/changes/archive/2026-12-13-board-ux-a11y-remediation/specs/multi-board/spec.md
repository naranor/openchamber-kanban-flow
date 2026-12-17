## ADDED Requirements

### Requirement: Create and rename rejections stay in the dialog

When create or rename board apply rejects, the lifecycle dialog MUST stay open, MUST keep the entered drafts, and MUST show the error inside the dialog with `role="alert"`. The invalid field MUST be associated when the error names a field. The dialog MUST NOT rely on `window.alert`. Successful create and rename behavior MUST stay as in the living header requirement.

#### Scenario: Rejected create shows an in-dialog error

- **WHEN** create board apply rejects with `Slug is required`
- **THEN** the create dialog stays open, the slug draft remains, and an alert inside the dialog shows `Slug is required`

#### Scenario: Rejected rename keeps the name draft

- **WHEN** rename apply rejects
- **THEN** the rename dialog stays open with the name draft and an in-dialog alert

---

### Requirement: Archive board uses a chrome confirm

`button.board-archive` MUST open the `surface-form-chrome` confirm dialog and MUST NOT call `window.confirm`. The body MUST include the selected board name and MUST state that the board can be restored later. Cancel MUST NOT archive. Confirm MUST run the living archive command. The primary action MUST NOT use the delete destructive treatment.

#### Scenario: Archive names the board and the restore promise

- **WHEN** the user activates Archive board on a board named `Ops`
- **THEN** the confirm dialog includes `Ops` and states that the board can be restored later

#### Scenario: Cancel does not archive

- **WHEN** the user cancels that confirm
- **THEN** the board stays selected and no archive apply runs

---

### Requirement: Lifecycle drafts survive unrelated paint

Create and rename drafts MUST live in renderer state. An unrelated paint while the lifecycle dialog is open MUST keep slug, name, and description drafts. `removeBoardBody` MUST NOT blank those fields. Switching boards MUST still abandon an open swarm form per the living swarm rule and MUST abandon an open create or rename dialog without writing.

#### Scenario: Rename draft survives paint

- **WHEN** the rename name field holds unsaved text and an unrelated paint runs
- **THEN** the rename dialog stays open and the name text is unchanged
