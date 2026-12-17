## ADDED Requirements

### Requirement: Interactive inventory uses settings dialog opener

Empty-board and detail interactive-control inventories that previously counted Auto-decompose and Save dispatcher settings inside `details.board-settings` MUST instead count the Board settings chrome opener (and, when the settings dialog is open for a scenario that opens it, the controls inside that dialog). Gate prompts (`div.card-complete-prompt`, `div.card-block-prompt`, `div.card-review-prompt`) MUST be allowed under `dialog.board-chrome-dialog` and MUST NOT be required under `div.board-column-header`.

#### Scenario: Block prompt not under column header

- **WHEN** a block prompt is open
- **THEN** `div.card-block-prompt` is not under `div.board-column-header` and lives under a chrome dialog

#### Scenario: Settings opener replaces in-flow settings switches in base inventory

- **WHEN** an empty unfiltered board is painted with settings closed
- **THEN** base filter chrome includes a Board settings opener and does not require Auto-decompose or Save dispatcher settings as in-flow siblings of Search
