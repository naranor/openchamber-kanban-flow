## ADDED Requirements

### Requirement: Atomic agent card graph

The domain module and the domain barrel MUST export `createCardGraph(board, input)`. `input` MUST be `{ nodes: readonly GraphNodeInput[]; ids: readonly { tempId: string; cardId: string }[]; nowIso: string; idempotencyKey?: string }`. Each `GraphNodeInput` MUST be `{ tempId: string; title: string; columnId: ColumnId; description?: string; priority?: number | null; assigneeProjectId?: string | null; parentTempIds?: readonly string[] }`. The function MUST NOT mutate `board`, MUST NOT read the clock, and MUST NOT generate an id. `ids` is the only source of card ids, supplied by the caller.

Validation MUST throw, and leave `board` unchanged, in this order: `nodes` missing or empty → `Graph nodes are required`; a blank `tempId` → `Temp id is required`; a repeated `tempId` → `Duplicate temp id: <tempId>`; `ids` length or temp ids differ from `nodes` → `Graph ids must match nodes`; a `tempId` equal to an existing task id or to any supplied `cardId` of a different temp id → `Temp id collides with a card id: <tempId>`; a supplied `cardId` that already exists or is duplicated → `Card id already exists: <cardId>`; a node title, column, priority, or project failure uses the same messages as `createCard` with `agentPlacement: true`; a `parentTempIds` entry that is neither another node’s `tempId` nor an existing task id → `Card not found: <id>`; a node that lists itself as a parent → `Card cannot depend on itself: <tempId>`; a cycle through `parentTempIds` → `Dependency cycle detected: ` plus the cycle refs. Agent column rules MUST be judged against the final parent set: a parent node is open unless its requested `columnId` is `done` or `archived`, and an existing parent is open unless its stored column is `done` or `archived`. A `ready` node with any open parent MUST throw `Cannot create a ready card while direct parents are open: ` plus `"<title>" (<id>)` joined by `, ` and MUST NOT store `todo`.

On success the returned board MUST contain every new card, each with its `cardId`, verbatim `description` or `''` when omitted, `priority` and `assigneeProjectId` under the same rules as agent `createCard`, `parentIds` of resolved card ids when `parentTempIds` is non-empty, and the requested `columnId` (no demotion). `linkCardParent` MUST NOT be used. Cards MUST be inserted in node order, each new card before the previous tasks, so the last node is index 0. When `idempotencyKey` is present and non-empty after trim, `graphIdempotencyKeys` MUST record `trimmedKey` → the ordered `{ tempId, cardId }[]` on a null-prototype map and MUST NOT write that key into `idempotencyKeys`.

#### Scenario: Three-node graph keeps an unblocked root in ready

- **WHEN** `createCardGraph` runs with project `p1` and nodes `root` (`ready`, no parents), `a` (`todo`, parent `root`), and `b` (`todo`, parent `root`), each with a description and an integer priority
- **THEN** the board has exactly those three new cards, `root` is `ready` with `assigneeProjectId` `p1` and that description and priority, `a` and `b` are `todo` with `parentIds` equal to the root card id, and no card was rewritten to a different column

#### Scenario: Ready child of a new open parent is rejected

- **WHEN** a node requests `ready` and `parentTempIds` names another node whose `columnId` is `todo`
- **THEN** `createCardGraph` throws `Cannot create a ready card while direct parents are open: ` and the message includes that parent node’s title, and the input board is unchanged

#### Scenario: Ready child of an existing done card stays ready

- **WHEN** a node requests `ready` with a project and `parentTempIds` is an existing card id whose column is `done`
- **THEN** the new card is `ready`, its `parentIds` is that existing id, and the existing card object is unchanged

#### Scenario: Graph idempotency map is separate from single-card keys

- **WHEN** `createCardGraph` runs with `idempotencyKey` `  graph-1  ` and the board already has `idempotencyKeys` entry `k0`
- **THEN** `graphIdempotencyKeys['graph-1']` is the ordered temp-id layout, `idempotencyKeys.k0` is unchanged, and no card stores the key

### Requirement: Graph apply is one write and replays the layout

`createCardGraph` MUST be an `APPLY_TYPES` entry. The service MUST reject guest `id` or `nowIso` inside the command input with `400` `Invalid apply wire`. On a miss, the service MUST call `newId` once per node and `nowIso` once, apply the domain function once, persist one catalog write, emit `kanban-flow.board-changed` once, and return `200` with `graphCards` equal to the ordered `{ tempId, cardId }[]`. A hit is a trimmed key whose every stored `cardId` still exists on that board. A hit MUST return `200` with that stored `graphCards`, MUST NOT call `newId` or `nowIso`, MUST NOT write, MUST NOT emit, and MUST ignore the new node payload. A key whose any `cardId` is missing from `tasks` MUST be a miss and MUST replace that key with the new layout on success, preserving other graph keys. Failure before a successful write MUST leave the loaded map unchanged. Replay success content at the plugin MUST include every stored `tempId` and `cardId` and MUST NOT consist solely of a `notice`.

#### Scenario: Acceptance graph replay returns the same ids

- **WHEN** a fake session creates three nodes under idempotency key `graph-k` with descriptions, priorities, and project `p1`, then repeats the call with the same key and a different title
- **THEN** both responses list the same three temp-id and card-id pairs, the board still has three cards from that call, and the second call does not write

#### Scenario: Stale graph key creates a new layout

- **WHEN** `graphIdempotencyKeys['graph-k']` points at a card id that is not on the board, and another key `other` still points at a live card
- **THEN** the apply creates new cards, `graph-k` maps to the new ids, and `other` is unchanged

#### Scenario: Failed graph leaves the map unchanged

- **WHEN** `createCardGraph` throws before the catalog write
- **THEN** no new card is persisted and `graphIdempotencyKeys` stays as loaded
