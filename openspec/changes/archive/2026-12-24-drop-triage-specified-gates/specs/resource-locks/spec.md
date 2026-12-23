## ADDED Requirements

### Requirement: Wait release uses Ready criteria without triageSpecified

When a resource wait clears and the card is in `todo`, the service MUST move it to `ready` when it has no unfinished direct child and no remaining `resourceWait`. The move MUST NOT require `triageSpecified`. An unfinished direct child MUST keep the card in `todo` after the wait clears. Grandchildren MUST NOT count. Parent status MUST NOT change this placement. A card that remains in `todo` MUST have `resourceWait` omitted.

#### Scenario: Unmarked waiter enters Ready when the lock is released

- **WHEN** a `todo` card without `triageSpecified` and with no unfinished direct children has its resource wait cleared
- **THEN** the card moves to `ready` and omits `resourceWait`

#### Scenario: Waiter with an open child stays in To Do

- **WHEN** a `todo` card with a direct child outside Done and Archived has its resource wait cleared
- **THEN** the card stays in `todo` and omits `resourceWait`
