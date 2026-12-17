## ADDED Requirements

### Requirement: APPLY_TYPES includes deleteCards

`APPLY_TYPES` MUST grow from 36 to 37 by adding exactly `deleteCards`. The service MUST accept authorized `POST /v1/apply` with `command.type === 'deleteCards'`.

#### Scenario: APPLY_TYPES length is 37

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly thirty-seven values including `deleteCards`

### Requirement: deleteCards guest wire

Guest apply wire for `deleteCards` MUST be `{ boardSlug, command: { type: 'deleteCards', input: { ids } } }` where `ids` is a non-empty array of strings. The service MUST reject guest-supplied `nowIso`, empty `ids`, non-array `ids`, and non-string elements with the same invalid-wire style as other apply rejects. Duplicate ids MUST be collapsed preserving first-seen order before domain apply.

#### Scenario: Guest deleteCards omits nowIso

- **WHEN** a guest sends `deleteCards` with only `{ ids: ['a', 'b'] }`
- **THEN** the service injects `nowIso` and applies the batch

#### Scenario: Empty ids rejected

- **WHEN** a guest sends `deleteCards` with `ids: []`
- **THEN** the response is 400 invalid apply wire and nothing is written

### Requirement: deleteCards atomic batch persist

On `deleteCards`, the service MUST apply one domain batch delete with `priorEvents`, set persisted `events` to `outcome.events` (REPLACE, same as `deleteCard`), write once, emit once, run attachment GC over the union of pre-mutate attachments of all removed cards, then best-effort stop sessions (see stop requirement). If any id is missing from the board before mutation, the service MUST return 400 `Card not found: <id>` with no write.

#### Scenario: Missing id fails the whole batch

- **WHEN** `ids` includes a missing card id
- **THEN** nothing is written and the error names that id

#### Scenario: Successful batch one write one emit

- **WHEN** `deleteCards` removes two existing cards
- **THEN** exactly one catalog write and one `kanban-flow.board-changed` emit occur

### Requirement: Service stops sessions after delete

After a successful persist of `deleteCard` or `deleteCards`, the service MUST best-effort call `sessions.stop` for each distinct pre-mutate `assigneeSessionId` of the removed card(s). Stop MUST run after the catalog write. Stop failure or absent stop port MUST be logged without session content and MUST NOT change the HTTP success of the delete. Domain delete MUST NOT perform the stop.

#### Scenario: Single delete stops the card session

- **WHEN** `deleteCard` removes a card with `assigneeSessionId: 'ses-1'`
- **THEN** after persist the service calls `sessions.stop('ses-1')`

#### Scenario: Batch delete stops each session once

- **WHEN** `deleteCards` removes two cards with sessions `ses-1` and `ses-2`
- **THEN** the service calls `sessions.stop` for `ses-1` and `ses-2` once each

#### Scenario: Stop failure does not fail delete

- **WHEN** `sessions.stop` rejects after a successful delete write
- **THEN** the delete HTTP response remains success and the error is logged without session content

## MODIFIED Requirements

### Requirement: deleteCard replaces events on persist

On `deleteCard` and `deleteCards`, the service MUST call the matching domain delete with `priorEvents` and MUST set persisted `events` to `outcome.events` (REPLACE). For every other apply type the service MUST set `nextEvents = [...target.events, ...outcome.events]` (APPEND).

#### Scenario: Non-delete commands still append

- **WHEN** apply runs `moveCard` on a board with prior events length `n`
- **THEN** persisted events length is `n` plus the move delta count

#### Scenario: deleteCard replaces entire journal

- **WHEN** apply runs `deleteCard` that prunes the journal to length `m`
- **THEN** persisted `events` length equals `m` and is not concatenated with the pre-delete array

#### Scenario: deleteCards replaces entire journal

- **WHEN** apply runs `deleteCards` that prunes the journal to length `m`
- **THEN** persisted `events.length` is `m`
