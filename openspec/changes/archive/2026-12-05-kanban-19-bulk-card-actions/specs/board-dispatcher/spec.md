## ADDED Requirements

### Requirement: readyEligible and runningCount for wake

For wake evaluation after apply, `readyEligible(board)` MUST equal the count of cards with `columnId === 'ready'` and `openParentsOf(board, id).length === 0`. `runningCount(board)` MUST equal the count of cards with `columnId === 'running'`.

#### Scenario: Ready card with open parent excluded

- **WHEN** a card is in `ready` but has an open parent
- **THEN** it does not increment `readyEligible`

---

### Requirement: wakeModeAfterApply for deleteCard

`wakeModeAfterApply('deleteCard', before, after)` MUST enqueue claim+stale iff `readyEligible(before) !== readyEligible(after)` OR `runningCount(before) !== runningCount(after)`; otherwise MUST enqueue neither pass. Wake enumeration docs MUST list `deleteCard` with this predicate.

#### Scenario: Delete running card wakes dispatcher

- **WHEN** `deleteCard` removes a `running` card and `runningCount` decreases
- **THEN** claim+stale is enqueued after persist

#### Scenario: Delete inert archived with no count change does not wake

- **WHEN** `deleteCard` removes an `archived` card and both `readyEligible` and `runningCount` are unchanged
- **THEN** no dispatcher pass is enqueued for that apply

#### Scenario: Delete parent promoting children wakes when readyEligible changes

- **WHEN** `deleteCard` cascade-promotes `todo` children to `ready` and `readyEligible` increases
- **THEN** claim+stale is enqueued after persist