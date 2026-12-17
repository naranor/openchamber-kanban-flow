## ADDED Requirements

### Requirement: Settings and gate-dialog chrome on live surfaces

Both panel and page MUST include CSS for `.board-settings-dialog`, gate prompt dialogs, detail section groups, and primary/secondary action classes in `panel/style.css` alongside existing `.board-chrome-dialog*` and `.swarm-template*` rules. Open overlays `detail`, `move`, `review`, `complete`, and `block` MUST continue to follow living paint eligibility; only mount parent for review/complete/block prompts changes to chrome dialogs per `surface-form-chrome`.

#### Scenario: Styles ship on both surfaces

- **WHEN** panel and page load
- **THEN** both surfaces share `panel/style.css` rules for board-settings dialog and gate dialogs
