# agent-board-tools Specification

## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these eight tool ids: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, and `kanban_return_from_review`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, or token.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the eight locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

### Requirement: kanban_show tool

`kanban_show` MUST accept `{ cardId: string }`, call `GET /v1/cards/:id`, and on 404 return error content with no write. On 200 it MUST format content from `{ id, title, description, status, comments, parents }` where `comments` is `[]` when none and each parent is `{ id, title, columnId, completionSummary? }` with `completionSummary` included only when that key is set on the parent and the parent `columnId` is `done` or `archived`. After the status/comments/parents block it MUST include `Review summary: <verbatim>` and `Review return reason: <verbatim>` only when those top-level keys are set on the requested card; it MUST never return them as `null`.

#### Scenario: Show returns locked fields including parent completion texts

- **WHEN** `kanban_show` runs for a card whose parents include a `done` card with `completionSummary` and a `todo` parent without one
- **THEN** content includes title, description, status, comments, both parents’ id/title/columnId, and `completionSummary` only for the done parent

#### Scenario: Unknown cardId fails without writing

- **WHEN** `kanban_show` runs for a missing card id
- **THEN** the tool returns error content and no document write occurs

### Requirement: kanban_move tool column gate

`kanban_move` MUST accept `{ cardId, columnId }`. When `columnId` is `done`, the plugin MUST reject with error content that names `kanban_complete` and MUST NOT call apply. When `columnId` is `blocked` or `archived`, the plugin MUST reject with error content stating that block/unblock wait for slice 14 and MUST NOT call apply. When `columnId` is `review`, it MUST reject with error content naming `kanban_request_review` and MUST NOT call apply. Other `ColumnId` values MUST `POST /v1/apply` `{ type: 'moveCard', input: { id: cardId, columnId } }` subject to domain rules (including the open-parent gate for `review`). This gate MUST NOT be applied on raw human `POST /v1/apply` `moveCard` (human UI may still move to `done`/`archived`/`blocked`).

#### Scenario: Move to done is rejected naming kanban_complete

- **WHEN** `kanban_move` targets `done`
- **THEN** the tool error content names `kanban_complete` and no apply request is sent

#### Scenario: Move to blocked or archived points to slice 14

- **WHEN** `kanban_move` targets `blocked` or `archived`
- **THEN** the tool error content states block/unblock wait for slice 14 and no apply request is sent

#### Scenario: Agent move to review is rejected

- **WHEN** `kanban_move` targets `review`
- **THEN** it names `kanban_request_review` and sends no apply request

#### Scenario: Move to an allowed column applies moveCard

- **WHEN** `kanban_move` targets `todo` for an existing card
- **THEN** the service applies `moveCard` and persists the status change

## ADDED Requirements

### Requirement: kanban_request_review tool

`kanban_request_review` MUST accept `{ cardId: string, summary: string }`. Before discovery or HTTP it MUST reject `summary.trim() === ''` with content `Review summary is required`. For a non-blank summary it MUST post `{ type: 'requestReview', input: { id: cardId, summary } }`, with no `nowIso`, and return service error or success content without inventing fields.

#### Scenario: Request review validates locally

- **WHEN** `summary` is blank
- **THEN** the tool returns `Review summary is required` and makes no HTTP request

#### Scenario: Request review uses the service wire

- **WHEN** a non-blank summary is supplied
- **THEN** the tool posts the exact request-review wire and the service persists the handoff

### Requirement: kanban_return_from_review tool

`kanban_return_from_review` MUST accept `{ cardId: string, reason: string }`. Before discovery or HTTP it MUST reject `reason.trim() === ''` with content `Review return reason is required`. For a non-blank reason it MUST post `{ type: 'returnFromReview', input: { id: cardId, reason } }`, with no destination and no `nowIso`.

#### Scenario: Return validates locally

- **WHEN** `reason` is blank
- **THEN** the tool returns `Review return reason is required` and makes no HTTP request

#### Scenario: Return uses no destination field

- **WHEN** a non-blank reason is supplied
- **THEN** the tool posts only `id` and `reason`, and the service computes `ready` or `todo` from current parents

