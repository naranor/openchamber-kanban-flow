## ADDED Requirements

### Requirement: Plugin create and show runtime pin

`kanban_create` MUST accept optional `skills`, `model`, and `modelProvider` with the same rules as create-wire (absent → omit, no parent inherit; keyed replay ignores pin). `kanban_show` text MUST include `Skills: a, b` (comma-space joined in array order), `Model: …`, and `Model provider: …` when those fields are present on the card, and MUST omit those lines when absent.

#### Scenario: Show prints pin lines

- **WHEN** `kanban_show` runs for a card with `skills: ['a', 'b']`, `model: 'm'`, `modelProvider: 'p'`
- **THEN** the text includes `Skills: a, b`, `Model: m`, and `Model provider: p`

#### Scenario: Create forwards pin

- **WHEN** `kanban_create` is called with `skills: ['s1']` and `model: 'm1'`
- **THEN** the created card stores those fields
