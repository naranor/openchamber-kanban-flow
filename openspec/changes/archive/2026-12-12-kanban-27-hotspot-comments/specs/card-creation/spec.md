## ADDED Requirements

### Requirement: Hotspot file card create via composite

The `ensureHotspotFileCard` expand path MUST create cards through domain `createCard` in column `triage` with `title` equal to the wire `path` and `idempotencyKey` `hotspot-file:` concatenated with the same `path` string. The create MUST NOT set tenant, skills, model, modelProvider, goal, or PR fields. Living idempotent `createCard` behavior when the idempotency map already holds an id MUST still apply inside the chain.

#### Scenario: Idempotency key format

- **WHEN** expand runs for `path: 'pkg/mod.ts'`
- **THEN** the first command includes `idempotencyKey: 'hotspot-file:pkg/mod.ts'`