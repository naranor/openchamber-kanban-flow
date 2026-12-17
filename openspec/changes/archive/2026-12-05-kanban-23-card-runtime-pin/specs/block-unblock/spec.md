## ADDED Requirements

### Requirement: Block and unblock preserve runtime pin

`blockCard` and `unblockCard` MUST preserve `skills`, `model`, and `modelProvider` when present.

#### Scenario: Block keeps pin

- **WHEN** a card with `model: 'm1'` is blocked
- **THEN** the card still has `model: 'm1'`
