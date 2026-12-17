## ADDED Requirements

### Requirement: Auto-decompose control in board-settings dialog

The «Auto-decompose» switch MUST mount inside `dialog.board-settings-dialog` on both surfaces (not inside an in-flow `details.board-settings` within `section.board-filters`). Domain `autoDecompose` storage, wire `setBoardAutoDecompose`, and create-only trigger semantics MUST remain unchanged.

#### Scenario: Auto-decompose visible only in settings dialog

- **WHEN** the settings dialog is closed
- **THEN** the Auto-decompose switch is not visible in the filter toolbar
- **WHEN** the user opens Board settings
- **THEN** Auto-decompose is available inside the dialog and reflects `autoDecompose === true` when set
