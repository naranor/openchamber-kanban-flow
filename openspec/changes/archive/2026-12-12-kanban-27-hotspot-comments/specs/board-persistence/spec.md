## ADDED Requirements

### Requirement: Hotspot file idempotency keys in document

When `ensureHotspotFileCard` creates a card, the persisted board document MUST record the living `idempotencyKeys` map entry mapping trimmed key `hotspot-file:<path>` to the created card id. Repeat apply that hits title+description match MUST leave the map unchanged when no write occurs.

#### Scenario: Map records hotspot key on create

- **WHEN** a new file card is created for `path: 'a/b.ts'`
- **THEN** `idempotencyKeys['hotspot-file:a/b.ts']` equals the new card id after round-trip serialize