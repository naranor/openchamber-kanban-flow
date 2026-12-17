## ADDED Requirements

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
