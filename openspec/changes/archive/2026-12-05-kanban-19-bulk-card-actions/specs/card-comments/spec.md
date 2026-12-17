## ADDED Requirements

### Requirement: deleteCard removes embedded comments

`deleteCard` MUST remove the entire task row from `board.tasks`. Embedded `comments` on that task MUST NOT remain in board state or in pruned events referencing the deleted id.

#### Scenario: Comments gone with task

- **WHEN** `deleteCard` succeeds on a card that had comments
- **THEN** no comment data remains on `board.tasks` for that id and no `card.commented` events retain `cardId` equal to the deleted id