## ADDED Requirements

### Requirement: Column header hosts select-all when bulk chrome is on

When bulk card checkboxes are shown on the board, each painted `.board-column-header` MUST host the column select-all checkbox required by `bulk-card-actions` (class `board-column-select-all`) in addition to the existing column title, count, and `+` add control. The select-all control MUST NOT replace or remove the `+` button. When bulk checkboxes are not shown, the header MUST omit the select-all control.

#### Scenario: Header gains select-all only in bulk chrome

- **WHEN** select mode is on and the Ready column is painted
- **THEN** `.board-column-header` for Ready contains `input.board-column-select-all` and still contains the `+` add control

#### Scenario: Header omits select-all outside bulk chrome

- **WHEN** select mode is off and the selection set is empty
- **THEN** no `.board-column-select-all` is mounted in any column header
