## ADDED Requirements

### Requirement: deleteCard primitive and applyBoardCommand priorEvents

`BoardCommand` primitives MUST include `deleteCard` (twenty-six primitives total with the prior twenty-five). `applyBoardCommand(board, command, priorEventCount = 0, priorEvents?)` when `command.type === 'deleteCard'` MUST require `priorEvents` and MUST return `deleteCard(board, priorEvents, input)` with `outcome.events` as the full journal. When `priorEvents` is absent for `deleteCard`, the function MUST throw `Error('deleteCard requires priorEvents')`. All non-`deleteCard` commands MUST keep append-only stamping via `priorEventCount` without requiring `priorEvents`.

#### Scenario: deleteCard without priorEvents throws

- **WHEN** `applyBoardCommand` is called with `type: 'deleteCard'` and no `priorEvents`
- **THEN** it throws with message `deleteCard requires priorEvents`

#### Scenario: deleteCard with priorEvents returns full journal

- **WHEN** `applyBoardCommand` runs `deleteCard` with the board's current events array
- **THEN** `outcome.events` is the complete pruned and renumbered journal, not append deltas alone

---

### Requirement: deleteCard forbidden in command chains

`applyBoardCommandChain` MUST throw `Error('deleteCard is not allowed in command chains')` if any step has `type === 'deleteCard'`.

#### Scenario: Chain containing deleteCard throws

- **WHEN** a command chain includes `deleteCard` as any step
- **THEN** the chain throws with message `deleteCard is not allowed in command chains`

---

### Requirement: deleteCard algorithm prune promote and renumber

`deleteCard(board, events, { id, nowIso })` MUST: reject missing id with `Card not found: <id>`; if the card is `running` or has an open run attempt, close the open attempt as `abandoned` without `summary`, omit `assigneeSessionId`, and MUST NOT call `sessions.stop`; remove the task from `tasks` (embedded `comments` and `runAttempts` removed with the task); strip `id` from survivor `parentIds` and `triageDecomposedChildIds` omitting empty keys; promote-only every remaining `todo` whose remaining parents are all closed to `ready` without demotion (including when the deleted parent was already closed); prune events by dropping any event with `cardId === id`, dropping `card.linked` / `card.unlinked` when `parentId === id`, and patching `card.triage_decomposed` `childIds` (drop event when empty); append cascade `card.moved` with `cascade: true` for each promote in `next.tasks` order; `renumberEventSeqs` so `seq` is contiguous `1..n`; MUST NOT call `unlinkCardParent`; MUST NOT emit `card.deleted`.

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

---

### Requirement: deleteCard journal invariant

After `deleteCard`, no remaining event MUST reference the deleted id in `cardId`, `parentId`, or triage `childIds`.

#### Scenario: Pruned journal has no deleted id references

- **WHEN** `deleteCard` succeeds for id `x`
- **THEN** every event in `outcome.events` omits `x` from `cardId`, `parentId`, and `childIds`