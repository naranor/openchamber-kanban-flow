## ADDED Requirements

### Requirement: deleteCard cleans triageDecomposedChildIds on survivors

When `deleteCard` removes id `x`, every surviving task MUST drop `x` from `triageDecomposedChildIds` and omit the key when empty.

#### Scenario: Survivor triage marker stripped

- **WHEN** survivor task listed `x` in `triageDecomposedChildIds` and `deleteCard` removes `x`
- **THEN** the survivor no longer references `x` in `triageDecomposedChildIds`

---

### Requirement: deleteCard prunes card.triage_decomposed childIds events

During event prune for `deleteCard`, every `card.triage_decomposed` event MUST remove the deleted id from `childIds` and MUST drop the entire event when `childIds` becomes empty.

#### Scenario: Triage decomposed event patched or dropped

- **WHEN** a `card.triage_decomposed` event includes deleted id `x` in `childIds` alongside other ids
- **THEN** the surviving event omits `x` from `childIds`

#### Scenario: Empty childIds drops event

- **WHEN** `childIds` would be empty after removing deleted id `x`
- **THEN** that `card.triage_decomposed` event is not in the pruned journal