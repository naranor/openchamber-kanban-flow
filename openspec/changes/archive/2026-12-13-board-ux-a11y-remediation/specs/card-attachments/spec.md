## ADDED Requirements

### Requirement: Remove attachment uses the chrome confirm

Remove on an attachment MUST open the `surface-form-chrome` confirm dialog and MUST NOT call `window.confirm`. The dialog MUST include the attachment name. Cancel MUST NOT call `removeCardAttachment`. Confirm MUST run the living remove apply. Download and add behavior MUST stay unchanged.

#### Scenario: Remove names the attachment

- **WHEN** the user activates Remove on an attachment named `notes.txt`
- **THEN** a chrome confirm dialog includes `notes.txt` and `window.confirm` is not called

#### Scenario: Cancel keeps the attachment

- **WHEN** the user cancels that dialog
- **THEN** `removeCardAttachment` does not run and the attachment remains
