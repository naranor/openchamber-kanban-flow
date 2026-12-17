## ADDED Requirements

### Requirement: deleteCards domain batch

The domain MUST export `deleteCards(board, events, { ids, nowIso })` that removes every listed id in one result. Among selected ids, order MUST be descendants-before-ancestors. Blank `nowIso` → `Timestamp is required`. Missing id → `Card not found: <id>` with no mutation. Survivors follow the same cascade as single `deleteCard`. Returned `events` are the full pruned journal. Domain MUST NOT call host session APIs.

#### Scenario: Child removed before parent when both selected

- **WHEN** `deleteCards` runs with ids `[parent, child]` where `child.parentIds` includes `parent`
- **THEN** both are absent afterward and the domain processed `child` before `parent`

#### Scenario: Missing id is atomic

- **WHEN** `ids` is `['a', 'missing']` and only `a` exists
- **THEN** the call throws `Card not found: missing` and the board is unchanged
