## ADDED Requirements

### Requirement: graphIdempotencyKeys board field round-trip

`BoardState` MUST parse and serialize optional `graphIdempotencyKeys` as a null-prototype own-key map of non-empty trimmed string keys to a non-empty array of `{ tempId: string, cardId: string }`. Serialize MUST omit the property when absent or empty. Deserialize MUST load a valid object into a null-prototype map. Deserialize MUST reject arrays, non-objects, empty arrays, missing `tempId` or `cardId`, non-strings, and strings that are empty after trim or not equal to their own trim, with `Invalid board payload in storage`. The map MUST live on the board document, never on `TaskCard`. Commands other than `createCardGraph` and `deleteCard` MUST preserve the map. `deleteCard` MUST remove every graph key whose any `cardId` equals the deleted id, and MUST omit `graphIdempotencyKeys` when the map becomes empty. Single-card `idempotencyKeys` cleanup is unchanged.

#### Scenario: Round trip keeps the layout

- **WHEN** a board with `graphIdempotencyKeys['graph-k']` equal to `[{ tempId: 'root', cardId: 'c1' }]` is serialized and parsed
- **THEN** the loaded map own entry `graph-k` is that one pair and the card has no graph key field

#### Scenario: Invalid graph map is rejected

- **WHEN** `graphIdempotencyKeys` is an array, or a key maps to `[]`, or a pair has `tempId` `""`
- **THEN** parse throws `Invalid board payload in storage`

#### Scenario: deleteCard drops a graph key that names the card

- **WHEN** `deleteCard` removes `c1` and `graph-k` contains `c1` while `other` does not
- **THEN** the saved board omits `graph-k` and still has `other`

#### Scenario: Empty graph map is omitted

- **WHEN** the only graph key is removed by `deleteCard`
- **THEN** the serialized board omits `graphIdempotencyKeys`
