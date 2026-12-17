# card-ordering Specification

## Purpose

Cards in a column are shown by an optional integer priority, then by creation time; stored task order is never changed by display.

## Requirements

### Requirement: Optional card priority

`TaskCard` MUST allow an optional field `priority` of type `number`. A card without the key MUST have no priority, and a card MUST NOT carry `priority: undefined`. `serializeBoardState` MUST write the key `priority` only for a card whose priority is defined. `deserializeBoardState` MUST read the key `priority` when it is present, and the value MUST be a number for which `Number.isInteger` is true, otherwise it MUST throw `Invalid task record: malformed fields`. A stored `null` priority MUST be that malformed case. An absent key MUST give a card without a priority. A stored `priority` MUST NOT be rewritten by load.

#### Scenario: Priority round trip

- **WHEN** a board with one card whose `priority` is `-3` is serialized and deserialized
- **THEN** the serialized card has `priority` equal to `-3` and the restored card has `priority` equal to `-3`

#### Scenario: Unset priority has no key

- **WHEN** a card without a priority is serialized
- **THEN** the serialized card has no `priority` key and the restored card has no `priority` key

#### Scenario: Malformed priority

- **WHEN** a stored task has `priority` set to `1.5`, `"2"`, `null`, `true`, or `{}`
- **THEN** deserialization throws `Invalid task record: malformed fields`

### Requirement: Column order

The domain MUST export `cardsInColumn(board, columnId)`. It MUST return a new array that holds only the cards of that column and MUST NOT mutate the board. The array MUST be ordered by this comparator and sorted stably. A card with a priority MUST come before a card without one. Two cards with priorities MUST compare by `a.priority - b.priority`, so the smaller number comes first. Two cards without a priority MUST compare by `createdAtIso` as strings in ascending order. Two cards with equal priorities, or equal `createdAtIso` values when both lack a priority, MUST keep their order in `board.tasks`. The two tie rules are intended to differ: among equal priorities the order of `board.tasks` decides, where a created card comes first, and among cards without a priority the older card comes first. `createdAtIso` is compared as the stored string with no parsing or validation, and the slice does not validate its format. `cardsInColumn` MUST stay unfiltered for invariants and non-view pickers, while the renderer MUST draw each visible column's cards from `visibleCardsInColumn(board, columnId)` (which preserves the exact `cardsInColumn` order) on the panel and on the page.

#### Scenario: Priority first, smaller number higher

- **WHEN** a column holds cards with priorities `5`, none, `-1`, and `2` in `tasks` order
- **THEN** `cardsInColumn` returns the cards with priorities `-1`, `2`, `5`, and then the card without a priority

#### Scenario: Equal priority keeps tasks order

- **WHEN** two cards have priority `1` and appear in `tasks` as `a` then `b`
- **THEN** `cardsInColumn` returns `a` then `b`

#### Scenario: Unprioritized by creation time

- **WHEN** three cards without a priority have `createdAtIso` `2026-12-04T03:00:00.000Z`, `2026-12-04T01:00:00.000Z`, and `2026-12-04T02:00:00.000Z` in `tasks` order
- **THEN** `cardsInColumn` returns them in the order of the timestamps `01`, `02`, `03`

#### Scenario: Equal timestamps keep tasks order

- **WHEN** two cards without a priority share one `createdAtIso` and appear as `a` then `b`
- **THEN** `cardsInColumn` returns `a` then `b`

#### Scenario: Other columns are excluded

- **WHEN** the board has cards in `todo` and `done`
- **THEN** `cardsInColumn(board, 'todo')` returns only the `todo` cards

#### Scenario: Rendered order follows the rule

- **WHEN** a board with a prioritized card (`priority: -1`, title `'Task High'`) and two older unprioritized cards (titles `'Task Early'`, `'Task Late'`) in one column is painted first unfiltered and then with `filters: { search: 'task' }` matching all three cards
- **THEN** the `div.board-card` nodes of that column appear in the exact order of `visibleCardsInColumn` (same as `cardsInColumn`: High, Early, Late) and `board.tasks` is unchanged

#### Scenario: Both surfaces use the order

- **WHEN** the same board is painted by the panel entry and by the page entry
- **THEN** both show the cards of each visible column in the order of `visibleCardsInColumn`

#### Scenario: Input board is not mutated

- **WHEN** `cardsInColumn` runs
- **THEN** `board.tasks` has the same elements in the same order afterwards
