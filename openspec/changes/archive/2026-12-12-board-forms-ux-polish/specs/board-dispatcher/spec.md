## ADDED Requirements

### Requirement: Dispatcher settings UI lives in board-settings dialog

Guest presentation of dispatcher number fields and Save MUST follow `surface-form-chrome` and the modified `board-filters` dispatcher strip: mount only inside `dialog.board-settings-dialog`. Domain and wire `setBoardDispatcherSettings` semantics MUST remain unchanged.

#### Scenario: No in-flow dispatcher strip

- **WHEN** the board paints with settings dialog closed
- **THEN** `section.board-dispatcher-settings` is absent from the document flow above `.board-columns`
