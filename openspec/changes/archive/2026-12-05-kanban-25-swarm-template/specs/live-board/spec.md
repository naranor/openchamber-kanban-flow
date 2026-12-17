## ADDED Requirements

### Requirement: Swarm chrome and CSS on live surfaces

Both live panel and page surfaces MUST render the swarm template control in board chrome without changing `BOARD_COLUMNS`. Styles for `.swarm-template*` and `.swarm-template-error` MUST live in `panel/style.css` and apply on both surfaces.

#### Scenario: Columns unchanged after swarm UI

- **WHEN** the swarm control is present on a loaded board
- **THEN** the eight status columns remain the living `BOARD_COLUMNS` set
