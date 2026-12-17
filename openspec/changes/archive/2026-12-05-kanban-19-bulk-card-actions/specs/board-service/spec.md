## ADDED Requirements

### Requirement: APPLY_TYPES includes deleteCard

`APPLY_TYPES` MUST contain exactly twenty-eight values: the prior twenty-seven plus `deleteCard`. The service MUST accept `POST /v1/apply` with `command.type === 'deleteCard'` when authorized.

#### Scenario: Apply types length is twenty-eight

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly twenty-eight values including `deleteCard`

---

### Requirement: deleteCard guest wire rejects nowIso

Guest apply wire for `deleteCard` MUST be `{ boardSlug, command: { type: 'deleteCard', input: { id } } }` only. The service MUST reject guest-supplied `nowIso` on `deleteCard` input using the same rejection style as other guest timestamp rejects.

#### Scenario: Guest deleteCard omits nowIso

- **WHEN** a guest sends `deleteCard` with only `{ id }` in `input`
- **THEN** the service applies using server `nowIso` and persists successfully when the card exists

#### Scenario: Guest deleteCard with nowIso rejected

- **WHEN** a guest sends `deleteCard` input that includes `nowIso`
- **THEN** the service rejects the apply with the living invalid-apply-wire style and does not mutate the board

---

### Requirement: deleteCard replaces events on persist

On `deleteCard`, the service MUST call `applyBoardCommand(board, cmd, target.events.length, target.events)` and MUST set persisted `events` to `outcome.events` (REPLACE). For every other apply type the service MUST set `nextEvents = [...target.events, ...outcome.events]` (APPEND).

#### Scenario: Non-delete commands still append

- **WHEN** apply runs `moveCard` on a board with prior events length `n`
- **THEN** persisted events length is `n` plus the move delta count

#### Scenario: deleteCard replaces entire journal

- **WHEN** apply runs `deleteCard` that prunes the journal to length `m`
- **THEN** persisted `events` length equals `m` and is not concatenated with the pre-delete array

---

### Requirement: deleteCard response returns full events

Successful `deleteCard` HTTP responses MUST include `events` equal to the full persisted journal after replace. Guests MUST use that array for unread cursor and live merge (not a stale pre-prune snapshot).

#### Scenario: Response events match replaced journal

- **WHEN** `deleteCard` succeeds and the pruned journal has max `seq` equal to `k`
- **THEN** the response `events` array is the full journal with contiguous `seq` through `k`