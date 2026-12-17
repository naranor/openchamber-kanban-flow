## ADDED Requirements

### Requirement: Page board lifecycle sits in Board actions

On the page surface, Create board, Rename board, Archive board, and Restore boards MUST be reachable from one Board actions control (dialog or menu) and MUST NOT each occupy the always-visible header row beside the board picker. The board picker MUST remain visible. Controls MUST use the shared SDK button language per surface-form-chrome.

#### Scenario: Page header hides raw lifecycle row

- **WHEN** the page header is painted for an active board
- **THEN** Create board, Rename board, and Archive board are not each always-visible siblings of the board picker and one Board actions control reaches them
