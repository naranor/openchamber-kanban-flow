## ADDED Requirements

### Requirement: Create into ready enqueues dispatcher wake

Creating a card directly into `ready` MUST enqueue a claim+stale dispatcher pass for that `boardSlug` after the successful apply write/emit.

#### Scenario: Create ready wakes claim pass

- **WHEN** `createCard` into `ready` succeeds on a board with `maxConcurrentRunning` set and free capacity
- **THEN** a claim+stale pass is enqueued for that board
