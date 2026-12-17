## ADDED Requirements

### Requirement: Catalog parse, serialize, and board lifecycle events

The store MUST parse and serialize the root catalog `{ boards: BoardCatalogEntry[] }` with invariants from `multi-board` / `board-service` (unique slugs, exactly one non-archived `default`, `archived` only as `true` or omitted, nested board/events via living parsers). Legacy `{ board, events }` MUST be recognized as upgrade input (service performs the write). `BoardEvent` MUST include `board.created`, `board.archived`, `board.restored`, and `board.renamed` with the locked payloads. Card `BoardCommand` / `applyBoardCommand(board, events, command)` MUST continue to cover exactly the eighteen living card commands on one board’s state. Catalog lifecycle MUST be applied by an exported `applyBoardCatalogCommand(catalog, command)` (or equivalent exported name) that handles exactly `createBoard`, `archiveBoard`, `restoreBoard`, and `renameBoard` and returns the next catalog. The service apply route MUST dispatch card types to `applyBoardCommand` and lifecycle types to `applyBoardCatalogCommand`. Timeline labels MUST include `Board created`, `Board archived`, `Board restored`, and `Board renamed: <name>`. Guest keys `kanban-flow.board` / `kanban-flow.events` MUST remain migrate-courier only and MUST NOT be live SoT after the catalog exists.

#### Scenario: Catalog rejects duplicate slug

- **WHEN** deserialize receives two entries with the same slug
- **THEN** it throws an explicit invalid-catalog error and does not invent a repaired catalog

#### Scenario: Lifecycle events round-trip

- **WHEN** serialize/deserialize runs on a board whose events include `board.created` and `board.renamed`
- **THEN** both events round-trip with slug/name/description/timestamp fields intact

#### Scenario: applyBoardCatalogCommand createBoard

- **WHEN** `applyBoardCatalogCommand` runs `createBoard` with a valid slug on a catalog that already has `default`
- **THEN** the result catalog contains both boards and the new board’s events start with `board.created`

#### Scenario: Card applyBoardCommand stays eighteen

- **WHEN** the card `BoardCommand` type union and `applyBoardCommand` dispatch table are inspected
- **THEN** they include exactly the eighteen living card commands and do not dispatch `createBoard` / `archiveBoard` / `restoreBoard` / `renameBoard`
