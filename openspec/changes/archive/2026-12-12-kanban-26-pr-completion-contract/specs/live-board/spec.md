## ADDED Requirements

### Requirement: PR contract detail chrome on both surfaces

Both panel and page MUST render the PR completion contract detail control and bound-URL display for the open card. CSS for `.pr-completion-contract*` MUST live in `panel/style.css`. Live reload from `board-changed` MUST refresh contract and bind fields after a rejection journal write.

#### Scenario: Rejection event appears after live reload

- **WHEN** a PR rejection apply emits `board-changed` while the card detail is open
- **THEN** the card events section includes the new rejection without a full page remount requirement beyond existing live-board reload behavior
