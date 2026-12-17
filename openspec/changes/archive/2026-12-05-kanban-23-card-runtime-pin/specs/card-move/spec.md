## ADDED Requirements

### Requirement: Move preserves runtime pin

`moveCard` MUST preserve `skills`, `model`, and `modelProvider` when present on the moved card.

#### Scenario: Move keeps pin

- **WHEN** a card with `model: 'm1'` and `skills: ['a']` moves from `todo` to `ready`
- **THEN** the card still has the same `model` and `skills`
