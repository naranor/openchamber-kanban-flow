## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these twenty-two tool ids: `kanban_approve_review`, `kanban_attach`, `kanban_attachment_read`, `kanban_block`, `kanban_clarify`, `kanban_comment`, `kanban_complete`, `kanban_create`, `kanban_create_graph`, `kanban_decompose`, `kanban_edit`, `kanban_heartbeat`, `kanban_link`, `kanban_list`, `kanban_move`, `kanban_projects`, `kanban_reject_review`, `kanban_request_review`, `kanban_request_triage`, `kanban_show`, `kanban_unblock`, and `kanban_unlink`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`. The plugin and service MUST NEVER call a model or import `src/host/generate.ts`. No new manifest capabilities are required for these tools.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, token, or board slug.

`kanban_list` and `kanban_projects` MUST NOT use the helper that adds required `boardSlug`. Every other tool MUST still require a non-blank `boardSlug`.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the twenty-two locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

### Requirement: kanban_create tool

`kanban_create` MUST accept JSON Schema input `{ boardSlug: string, title: string, columnId: string, idempotencyKey?: string, description?: string, priority?: number | string, assigneeProjectId?: string, tenant?: string, parentIds?: string[], skills?: string[], model?: string, modelProvider?: string, goal?: boolean, goalMoveLimit?: number }` (no `id`). The schema MUST NOT expose `agentPlacement`. The plugin MUST send `agentPlacement: true` on every apply. It MUST reject blank `boardSlug.trim()`, blank `title.trim()`, and unknown `columnId` with error content and no board change. If `idempotencyKey` is present and `typeof` is not `'string'`, the tool MUST return error content naming `Invalid apply wire` and MUST NOT POST. When `idempotencyKey` is missing, `null`, or a string blank after trim, the tool MUST omit the field from apply input. When it is a non-blank string after trim, the tool MUST forward the trimmed string. `description` MUST be forwarded only when the key is present and the value is a string; a non-string MUST be `Invalid apply wire` with no POST. `priority` MUST be forwarded when the key is present and the value is a number, a string, or `null`; any other type MUST be `Invalid apply wire` with no POST. `assigneeProjectId` MUST be forwarded when the key is present and the value is a string or `null`; any other type MUST be `Invalid apply wire` with no POST. On success it MUST `POST /v1/apply` with body `{ boardSlug, command: { type: 'createCard', input: { title, columnId, agentPlacement: true } } }` plus the optional fields above only when forwarded, (service injects `id` and `nowIso` on actual creates) and return content that includes the response top-level `cardId` (new or existing). `running`, `done`, and `review` MUST be rejected by the agent placement rules. A replay success content MUST include that `cardId` and MUST NOT consist solely of a `notice` string.

#### Scenario: Create card through the service

- **WHEN** `kanban_create` runs with non-blank `boardSlug`, non-blank title, and a valid `columnId` of `todo`
- **THEN** the service apply path creates the card on that board with `agentPlacement: true`, persists via the single write helper, and the tool content includes the new card id from `cardId`

#### Scenario: Description priority and project are forwarded

- **WHEN** `kanban_create` runs with `description` `Do the work`, `priority` `2`, and `assigneeProjectId` `p1` on column `todo`
- **THEN** apply input includes those three fields and `agentPlacement: true`, and the stored card has that description, priority `2`, and project `p1`

#### Scenario: Blank title or unknown column is rejected

- **WHEN** `kanban_create` runs with blank title or an unknown `columnId` (and a non-blank `boardSlug`)
- **THEN** the tool returns error content and the board document is unchanged

#### Scenario: Optional idempotency key is forwarded

- **WHEN** `kanban_create` runs with non-blank trimmed `idempotencyKey` `agent-k1`
- **THEN** apply input includes `idempotencyKey: "agent-k1"` and success content includes the returned `cardId`

#### Scenario: Blank idempotency key is omitted

- **WHEN** `kanban_create` runs with `idempotencyKey: "  "`
- **THEN** apply input omits `idempotencyKey`

#### Scenario: Non-string idempotency key is rejected locally

- **WHEN** `kanban_create` runs with `idempotencyKey` set to a number
- **THEN** the tool returns error content naming `Invalid apply wire` and does not POST

#### Scenario: Replay returns prior cardId

- **WHEN** `kanban_create` already created a card with key `agent-k1` and a later `kanban_create` uses the same key with a different non-empty title
- **THEN** success content includes the original `cardId` and does not consist solely of a `notice`

#### Scenario: Agent create of ready without a project is rejected

- **WHEN** `kanban_create` requests `columnId` `ready` and omits `assigneeProjectId`
- **THEN** the tool content is `Project is required to create a ready card` and the board is unchanged

### Requirement: Agent APPLY_TYPES count forty-one

Plugin agent board tools MUST recognize service `APPLY_TYPES` length forty-one including `deleteCard`, `deleteCards`, `setMaxAttachmentBytes`, `removeCardAttachment`, `createCardGraph`, and `editCardFields`. Documentation for agent apply coverage MUST state forty-one types.

#### Scenario: Apply types length is forty-one

- **WHEN** `src/service/app.ts` `APPLY_TYPES` is parsed
- **THEN** it has length 41 and includes `createCardGraph` and `editCardFields`

#### Scenario: Agent tool allowlist includes deleteCard type

- **WHEN** agent apply validation compares command type to `APPLY_TYPES`
- **THEN** `deleteCard` is a listed apply type

#### Scenario: Apply types length documented as thirty

- **WHEN** agent-board-tools documentation of apply coverage is inspected
- **THEN** it states forty-one APPLY_TYPES including `deleteCards`, the attachment commands, `createCardGraph`, and `editCardFields`

#### Scenario: Apply types length documented as forty-one

- **WHEN** agent-board-tools documentation of apply coverage is inspected
- **THEN** it states forty-one APPLY_TYPES including `createCardGraph` and `editCardFields`

#### Scenario: Agent tool allowlist includes deleteCards type

- **WHEN** agent apply validation compares command type to `APPLY_TYPES`
- **THEN** `deleteCards` is a listed apply type and length is 41

## RENAMED Requirements

- FROM: `### Requirement: Agent APPLY_TYPES count twenty-eight`
- TO: `### Requirement: Agent APPLY_TYPES count forty-one`

## ADDED Requirements

### Requirement: kanban_list discovery and card read

`kanban_list` description MUST start with the domain export `ORCHESTRATOR_PROTOCOL`. Omitted `boardSlug` MUST `GET /v1/boards` and MUST NOT send `default` or any other slug. Content MUST include each board’s `slug`, `name`, and `archived` flag. A present `boardSlug` whose trim is empty MUST return `boardSlug is required` and MUST NOT GET. A non-blank slug MUST `GET /v1/boards/<slug>/cards` and content MUST include every task’s `id`, `title`, and `columnId`, plus `priority` and `assigneeProjectId` when those keys are set. The tool MUST NOT filter by `assigneeSessionId`. List and show MUST be allowed for any caller that can reach the service.

#### Scenario: Omitted slug lists boards and does not pick default

- **WHEN** `kanban_list` runs without `boardSlug` and the catalog has boards `alpha` and `default`
- **THEN** content includes both slugs and the request URL is `/v1/boards` with no query slug

#### Scenario: Blank slug is an error

- **WHEN** `kanban_list` runs with `boardSlug` `   `
- **THEN** content is `boardSlug is required` and no GET is sent

#### Scenario: Slug lists every card

- **WHEN** `kanban_list` runs with a board that has a `ready` card assigned to another session and a `todo` card
- **THEN** content includes both card ids and column ids

### Requirement: kanban_projects reads the catalog

`kanban_projects` MUST `GET /v1/projects` and MUST NOT require `boardSlug`. On `200` the content MUST include each project `id` and `name`. On `503` the content MUST be the response `error` string. The tool MUST NOT substitute a project id.

#### Scenario: Projects tool shows published ids

- **WHEN** the catalog has project `p1` named `App` and `kanban_projects` runs
- **THEN** content includes `p1` and `App`

#### Scenario: Unavailable catalog is the error string

- **WHEN** the catalog was never published and `kanban_projects` runs
- **THEN** content is `Project catalog is unavailable`

### Requirement: kanban_create_graph tool

`kanban_create_graph` MUST require `boardSlug` and `nodes` (non-empty array). Each node MUST include string `tempId`, string `title`, and string `columnId`. Optional per node: `description` (string), `priority` (number, string, or null), `assigneeProjectId` (string or null), `parentTempIds` (array of strings). Optional `idempotencyKey` follows the same trim and non-string rules as `kanban_create`. The plugin MUST `POST /v1/apply` `{ type: 'createCardGraph', input: { nodes, idempotencyKey? } }` and MUST NOT send `agentPlacement` (the command is always agent policy). Success content MUST list every returned `graphCards` entry as `tempId` and `cardId`. A wire-invalid node MUST return `Invalid apply wire` and MUST NOT POST.

#### Scenario: Graph tool returns the layout

- **WHEN** `kanban_create_graph` creates three nodes with key `graph-k`
- **THEN** content includes each `tempId` and `cardId` from `graphCards`

#### Scenario: Graph replay content is the stored layout

- **WHEN** the same key is sent again with a different node title
- **THEN** content includes the original temp ids and card ids and the board card count is unchanged

### Requirement: kanban_edit tool

`kanban_edit` MUST require `boardSlug` and `cardId`. It MUST accept optional `title`, `description`, `priority` (number, string, or null), and `assigneeProjectId` (string or null). If none of those four keys is present it MUST return `Edit field is required` and MUST NOT POST. It MUST `POST /v1/apply` `{ type: 'editCardFields', input: { id: cardId, ...forwarded keys } }` with no guest `nowIso`. Success content MUST include the card id.

#### Scenario: Edit forwards description only

- **WHEN** `kanban_edit` runs with `description` `Updated` and omits title, priority, and project
- **THEN** apply input has `id` and `description` and no `title`, and content includes the card id

#### Scenario: Edit with no field is rejected locally

- **WHEN** `kanban_edit` runs with only `boardSlug` and `cardId`
- **THEN** content is `Edit field is required` and no POST is sent

### Requirement: kanban_link and kanban_unlink tools

`kanban_link` and `kanban_unlink` MUST require `boardSlug`, `childId`, and `parentId`, all non-blank strings. They MUST apply `linkCardParent` and `unlinkCardParent`. They MUST NOT rewrite a successful domain demotion.

#### Scenario: Link posts linkCardParent

- **WHEN** `kanban_link` runs with non-blank `childId` and `parentId`
- **THEN** the apply type is `linkCardParent` with those ids

### Requirement: Show includes priority and project

`kanban_show` content and `GET /v1/cards/:id` JSON MUST include `Priority: <decimal>` and JSON `priority` when the card has `priority`, and `Project: <assigneeProjectId>` and JSON `assigneeProjectId` when that key is set. Both MUST be omitted when absent and MUST NOT be JSON `null`. Show MUST NOT refuse a card because `assigneeSessionId` belongs to another session. Existing show lines for description, comments, parents, work report, attachments, and run attempts stay.

#### Scenario: Show prints priority and project when set

- **WHEN** `kanban_show` runs for a card with `priority` `3` and `assigneeProjectId` `p1`
- **THEN** content includes `Priority: 3` and `Project: p1`

#### Scenario: Show of another session's card succeeds

- **WHEN** `kanban_show` runs for a `running` card whose `assigneeSessionId` is not the caller
- **THEN** the tool returns the card content and does not error about the session
