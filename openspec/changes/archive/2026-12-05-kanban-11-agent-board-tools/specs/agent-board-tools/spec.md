## ADDED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these tool ids: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, or token.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built `plugin/index.js` and `plugin/package.json` are inspected
- **THEN** the default export id is `kanban-flow`, the six locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

---

### Requirement: kanban_create tool

`kanban_create` MUST accept JSON Schema input `{ title: string, columnId: string }` only (no `id`, description, priority, or assignee). It MUST reject blank `title.trim()` and unknown `columnId` with error content and no board change. On success it MUST `POST /v1/apply` with wire `{ type: 'createCard', input: { title, columnId } }` (service injects `id` and `nowIso`) and return content naming the created card id. Any of the eight `ColumnId` values MUST be allowed.

#### Scenario: Create card through the service

- **WHEN** `kanban_create` runs with a non-blank title and a valid `columnId`
- **THEN** the service apply path creates the card, persists via the single write helper, and the tool content includes the new card id

#### Scenario: Blank title or unknown column is rejected

- **WHEN** `kanban_create` runs with blank title or an unknown `columnId`
- **THEN** the tool returns error content and the board document is unchanged

---

### Requirement: kanban_show tool

`kanban_show` MUST accept `{ cardId: string }`, call `GET /v1/cards/:id`, and on 404 return error content with no write. On 200 it MUST format content from `{ id, title, description, status, comments, parents }` where `comments` is `[]` when none and each parent is `{ id, title, columnId, completionSummary? }` with `completionSummary` included only when that key is set on the parent and the parent `columnId` is `done` or `archived`.

#### Scenario: Show returns locked fields including parent completion texts

- **WHEN** `kanban_show` runs for a card whose parents include a `done` card with `completionSummary` and a `todo` parent without one
- **THEN** content includes title, description, status, comments, both parents’ id/title/columnId, and `completionSummary` only for the done parent

#### Scenario: Unknown cardId fails without writing

- **WHEN** `kanban_show` runs for a missing card id
- **THEN** the tool returns error content and no document write occurs

---

### Requirement: kanban_comment tool

`kanban_comment` MUST accept `{ cardId, author, text }`, require non-blank `author.trim()` and `text.trim()`, and `POST /v1/apply` `{ type: 'addAgentComment', input: { id: cardId, author, text } }`. The comment MUST land in the same `comments[]` journal as human comments with `authorKind: 'agent'`. The service MUST NOT invent a default author.

#### Scenario: Agent comment appends with authorKind agent

- **WHEN** `kanban_comment` runs with non-blank author and text for an existing card
- **THEN** the card’s `comments` gains one entry with that author, `authorKind: 'agent'`, verbatim text, and a `card.commented` event with `authorKind: 'agent'`

#### Scenario: Blank author or text is rejected

- **WHEN** `kanban_comment` runs with blank author or blank text
- **THEN** the tool returns error content naming the required field and the board is unchanged

---

### Requirement: kanban_move tool column gate

`kanban_move` MUST accept `{ cardId, columnId }`. When `columnId` is `done`, the plugin MUST reject with error content that names `kanban_complete` and MUST NOT call apply. When `columnId` is `blocked` or `archived`, the plugin MUST reject with error content stating that block/unblock wait for slice 14 and MUST NOT call apply. Other `ColumnId` values MUST `POST /v1/apply` `{ type: 'moveCard', input: { id: cardId, columnId } }` subject to domain rules (including the open-parent gate for `review`). This gate MUST NOT be applied on raw human `POST /v1/apply` `moveCard` (human UI may still move to `done`/`archived`/`blocked`).

#### Scenario: Move to done is rejected naming kanban_complete

- **WHEN** `kanban_move` targets `done`
- **THEN** the tool error content names `kanban_complete` and no apply request is sent

#### Scenario: Move to blocked or archived points to slice 14

- **WHEN** `kanban_move` targets `blocked` or `archived`
- **THEN** the tool error content states block/unblock wait for slice 14 and no apply request is sent

#### Scenario: Move to an allowed column applies moveCard

- **WHEN** `kanban_move` targets `todo` for an existing card
- **THEN** the service applies `moveCard` and persists the status change

---

### Requirement: kanban_complete tool

`kanban_complete` MUST accept `{ cardId, summary }`, require non-blank `summary.trim()`, and `POST /v1/apply` `{ type: 'completeCard', input: { id: cardId, summary } }`. Domain MUST move the card to `done`, set `completionSummary` to the verbatim `summary` string (trim used only for the emptiness check), replace an existing `completionSummary` on re-complete, enforce the Done open-parent gate with exact message `Cannot move card to Done while direct parents are open: …`, emit `card.completed` then primary `card.moved` then cascaded `card.moved` (`cascade: true`) in `moveCard` child order, and apply the same child `todo↔ready` cascades as `moveCard` to `done`.

#### Scenario: Complete requires summary and moves to done with cascades

- **WHEN** `kanban_complete` runs with a non-blank summary on a card whose close promotes a child `todo`→`ready`
- **THEN** the card is `done` with `completionSummary` set, events are `[card.completed, card.moved, …cascaded card.moved]`, and the child cascade matches `moveCard` to `done`

#### Scenario: Blank summary is rejected

- **WHEN** `kanban_complete` runs with blank summary
- **THEN** the error is `Completion summary is required` (via tool content) and the board is unchanged

#### Scenario: Open parents block complete with Done move wording

- **WHEN** `kanban_complete` runs while a direct parent is open
- **THEN** the error matches `Cannot move card to Done while direct parents are open: …` and the board is unchanged

#### Scenario: Re-complete replaces completionSummary

- **WHEN** card `a` is already `done` with `completionSummary` `'Old'` and `kanban_complete` runs with summary `'New'`
- **THEN** the card stays `done` with `completionSummary` `'New'` and events include a fresh `card.completed` with summary `'New'`

---

### Requirement: kanban_heartbeat tool

`kanban_heartbeat` MUST accept `{ cardId }` and `POST /v1/apply` `{ type: 'heartbeatCard', input: { id: cardId } }`. Domain MUST leave `BoardState` fields deep-equal to the input board, append `{ kind: 'card.heartbeat', cardId, timestamp }`, and persist via the single write helper. Missing card MUST error without writing.

#### Scenario: Heartbeat appends event without changing card fields

- **WHEN** `kanban_heartbeat` runs for an existing `running` card
- **THEN** the card’s status and fields are unchanged, the event log gains one `card.heartbeat`, and the document is rewritten once

#### Scenario: Heartbeat on missing card fails

- **WHEN** `kanban_heartbeat` runs for an unknown id
- **THEN** the tool returns error content and the document is unchanged
