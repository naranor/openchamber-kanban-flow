## ADDED Requirements

### Requirement: idempotencyKeys board field round-trip

`BoardState` MUST parse and serialize optional `idempotencyKeys` as a null-prototype own-key map of non-empty trimmed string keys to non-empty trimmed string card ids. Serialize MUST omit the property when absent or empty. Deserialize MUST load a valid object into a null-prototype map (own keys only). Deserialize MUST reject arrays, non-objects, non-string values, and string keys or values that are empty after `trim()` or not equal to their own `trim()`, with the living error `Invalid board payload in storage`. The map MUST live on the board document for that slug, never on `TaskCard`. Unkeyed creates and every non-create command MUST preserve existing map entries through serialize/deserialize unless that command intentionally clears entries (`deleteCard` reclaim).

#### Scenario: Round-trip preserves map including proto-like key name

- **WHEN** a board with an own-key map entry `__proto__ → card-1` is serialized then deserialized
- **THEN** `Object.getPrototypeOf(map)` is `null`, and reading own property `__proto__` yields `card-1`

#### Scenario: Empty map omitted

- **WHEN** a board has no keys or an empty map
- **THEN** serialized JSON omits `idempotencyKeys`

#### Scenario: Invalid map shape rejected

- **WHEN** `idempotencyKeys` is an array, contains a non-string value, or contains a key or value that is `""` or `"  "`
- **THEN** deserialize fails with `Invalid board payload in storage`

#### Scenario: Unkeyed create preserves map

- **WHEN** an unkeyed create succeeds on a board that already has `idempotencyKeys`
- **THEN** the persisted board still contains the prior map entries

---

## MODIFIED Requirements

### Requirement: deleteCard algorithm prune promote and renumber

`deleteCard(board, events, { id, nowIso })` MUST: reject missing id with `Card not found: <id>`; if the card is `running` or has an open run attempt, close the open attempt as `abandoned` without `summary`, omit `assigneeSessionId`, and MUST NOT call `sessions.stop`; remove the task from `tasks` (embedded `comments` and `runAttempts` removed with the task); strip `id` from survivor `parentIds` and `triageDecomposedChildIds` omitting empty keys; remove every `idempotencyKeys` entry on that board whose value equals the deleted id and omit `idempotencyKeys` when the map becomes empty; promote-only every remaining `todo` whose remaining parents are all closed to `ready` without demotion (including when the deleted parent was already closed); prune events by dropping any event with `cardId === id`, dropping `card.linked` / `card.unlinked` when `parentId === id`, and patching `card.triage_decomposed` `childIds` (drop event when empty); append cascade `card.moved` with `cascade: true` for each promote in `next.tasks` order; `renumberEventSeqs` so `seq` is contiguous `1..n`; MUST NOT call `unlinkCardParent`; MUST NOT emit `card.deleted`.

#### Scenario: Deleted parent closed still promotes todo child

- **WHEN** parent `p` was already closed and child `c` is `todo` with only `p` as parent and `deleteCard` removes `p`
- **THEN** `c` becomes `ready` via cascade promote

#### Scenario: No tombstone or unlink primitive

- **WHEN** `deleteCard` completes
- **THEN** no `card.deleted` event exists and `unlinkCardParent` was not invoked

#### Scenario: Missing id rejected

- **WHEN** `deleteCard` runs for an id absent from `board.tasks`
- **THEN** it throws `Card not found: <id>` and the journal is unchanged

#### Scenario: Survivor parentIds stripped

- **WHEN** child `c` lists deleted id `p` in `parentIds` and `deleteCard` removes `p`
- **THEN** surviving `c.parentIds` omits `p` (and omits the key when empty)

#### Scenario: Delete frees the key for a new card and keeps other keys

- **WHEN** the map has `k1 → c1` and `k2 → c2` and `deleteCard` removes `c1`
- **THEN** the board map no longer contains `k1`, still contains `k2 → c2`, and a later create with `k1` creates a new card id distinct from `c1`
