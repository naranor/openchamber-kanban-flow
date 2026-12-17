## ADDED Requirements

### Requirement: Card list route

`GET /v1/boards/:slug/cards` MUST require bearer auth, resolve the slug with the same active-board rule as `GET /v1/document` (blank is not used on this path; unknown or archived slug → `404` `Board not found: <slug>`), and return `200` `{ slug, name, columns: [{ id, title }], cards }`. `columns` MUST be `BOARD_COLUMNS`. `cards` MUST include every task in board order with `id`, `title`, and `columnId`, plus `priority` and `assigneeProjectId` only when set. The handler MUST NOT drop a card because of `assigneeSessionId`.

#### Scenario: List returns every task

- **WHEN** GET `/v1/boards/alpha/cards` runs for a board with two tasks, one of them running under a session
- **THEN** the response is `200` and `cards` has both ids

#### Scenario: Missing board is 404

- **WHEN** GET `/v1/boards/missing/cards` runs
- **THEN** the response is `404` `Board not found: missing`

### Requirement: createCard agent fields on the wire

For `createCard`, the service MUST accept optional `description` (string), `priority` (number, string, or null), and `assigneeProjectId` (string or null), and optional `agentPlacement: true`. A non-string `description`, a `priority` that is not a number, string, or null, or an `assigneeProjectId` that is not a string or null MUST be `400` `Invalid apply wire` with no write. A string `priority` MUST be parsed with `parsePriority` before the domain call; a number MUST be passed through. `agentPlacement` any value other than `true` MUST be `400` `Invalid apply wire`. The domain result, including agent rejection messages, MUST be the HTTP `400` `error` and MUST NOT write.

#### Scenario: Agent ready without project does not write

- **WHEN** apply `createCard` sends `agentPlacement: true`, `columnId` `ready`, and no project
- **THEN** the response is `400` `Project is required to create a ready card` and the document is unchanged

#### Scenario: String priority is parsed

- **WHEN** apply `createCard` sends `priority` `" 4 "` and `columnId` `todo`
- **THEN** the stored card `priority` is `4`

### Requirement: Project catalog HTTP routes

`POST /v1/project-catalog` and `GET /v1/projects` MUST use the same bearer auth as `/v1/apply`. Their bodies and status codes MUST follow `agent-project-catalog`. They MUST NOT take the apply mutex in a way that persists the board. They MUST NOT emit `kanban-flow.board-changed`.

#### Scenario: Catalog post does not emit a board change

- **WHEN** POST `/v1/project-catalog` publishes one project
- **THEN** the response is success, GET `/v1/projects` returns that project, and `kanban-flow.board-changed` is not emitted

### Requirement: Show JSON includes priority and project

`GET /v1/cards/:id` JSON MUST include `priority` when the card has that key and `assigneeProjectId` when the card has that key, and MUST omit each when absent. It MUST NOT add either key as `null`.

#### Scenario: Card JSON omits unset priority

- **WHEN** GET card runs for a card with no `priority` and no `assigneeProjectId`
- **THEN** the JSON has neither key

#### Scenario: Card JSON includes both when set

- **WHEN** GET card runs for a card with `priority` `1` and `assigneeProjectId` `p1`
- **THEN** the JSON has `priority` `1` and `assigneeProjectId` `p1`
