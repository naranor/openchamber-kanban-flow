## ADDED Requirements

### Requirement: APPLY_TYPES includes ensureHotspotFileCard

`APPLY_TYPES` MUST grow from 35 to 36 by adding exactly `ensureHotspotFileCard`. The service MUST accept authorized `POST /v1/apply` with `command.type === 'ensureHotspotFileCard'`.

#### Scenario: APPLY_TYPES length is 36

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly 36 entries including `ensureHotspotFileCard`

---

### Requirement: ensureHotspotFileCard composite wiring

Structural invalid input for `ensureHotspotFileCard` MUST return HTTP 400 with `Invalid apply wire` and MUST NOT write. The type MUST expand in the same composite branch as `applySwarmTemplate` and triage composites and MUST NOT use `wireCommand`. Idempotent title+description match MUST return HTTP 200 with `cardId` without write or emit. Mutating success MUST perform one write and one emit and include `cardId`.

#### Scenario: Idempotent hotspot file card no write

- **WHEN** `ensureHotspotFileCard` runs and a task already matches title and description to `path`
- **THEN** HTTP 200 includes `cardId`, document bytes are unchanged, and no `kanban-flow.board-changed` emit occurs

#### Scenario: Mutating success one write one emit

- **WHEN** `ensureHotspotFileCard` creates a new file card
- **THEN** exactly one document write and one emit occur and the response includes `cardId`