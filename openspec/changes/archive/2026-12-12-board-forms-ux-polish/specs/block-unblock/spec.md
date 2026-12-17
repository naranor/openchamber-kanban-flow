## ADDED Requirements

### Requirement: Block prompt mounts in chrome dialog

Human block path MUST open `div.card-block-prompt` (type select, reason textarea, Confirm, Cancel, error) inside `dialog.board-chrome-dialog` per `surface-form-chrome`. Confirm MUST call `onBlockCard` with the selected `blockType` literal. The prompt MUST NOT mount inside `section.card-detail`. Unblock remains an immediate detail action.

#### Scenario: Block dialog on Move to Blocked

- **WHEN** Move to Blocked is chosen
- **THEN** the block prompt appears in a chrome dialog and Confirm is primary
