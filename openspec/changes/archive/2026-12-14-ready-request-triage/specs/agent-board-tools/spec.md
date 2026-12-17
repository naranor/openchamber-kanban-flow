## ADDED Requirements

### Requirement: kanban_request_triage tool

`kanban_request_triage` MUST accept `{ boardSlug: string, cardId: string, reason: string }`, reject blank `boardSlug.trim()`, blank `cardId.trim()`, and blank `reason.trim()` with error content and no apply, and on success `POST /v1/apply` with `{ boardSlug, command: { type: 'requestTriage', input: { id: cardId, reason } } }` (service injects `nowIso`). Success content MUST name the card id and that the card is in triage. `kanban_move` with source column `triage` MUST refuse every target via domain placement without inventing a bypass.

#### Scenario: Tool applies requestTriage

- **WHEN** `kanban_request_triage` runs with non-blank boardSlug, cardId, and reason for an existing ready card
- **THEN** one apply of `requestTriage` runs and the card lands in `triage` with that `blockReason`

#### Scenario: Blank reason rejected

- **WHEN** `kanban_request_triage` runs with blank reason
- **THEN** error content is returned and no apply is sent

#### Scenario: Move from triage refuses via placement

- **WHEN** `kanban_move` runs for a card in `triage` targeting `todo`
- **THEN** the tool returns error content from domain placement, no successful leave from `triage`, and no bypass apply

## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these fifteen tool ids: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`, `kanban_clarify`, `kanban_decompose`, `kanban_attach`, `kanban_attachment_read`, and `kanban_request_triage`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`. The plugin and service MUST NEVER call a model or import `src/host/generate.ts`. No new manifest capabilities are required for the attachment or request-triage tools.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, or token.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the fifteen locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

### Requirement: Required boardSlug on all plugin tools

Each of the fifteen tools (`kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`, `kanban_clarify`, `kanban_decompose`, `kanban_attach`, `kanban_attachment_read`, `kanban_request_triage`) MUST require a non-blank string `boardSlug` in its JSON Schema input in addition to that tool’s living fields. Missing or blank `boardSlug` MUST return error `{ content }` that names `boardSlug` and MUST NOT mutate the board and MUST NOT fall back to `default`. Apply tools MUST `POST /v1/apply` with top-level `boardSlug` plus the living command body. `kanban_show` MUST call `GET /v1/cards/:id?boardSlug=<slug>`. Unknown or archived slug MUST surface the service error content and MUST NOT mutate.

#### Scenario: Missing boardSlug rejected on create

- **WHEN** `kanban_create` runs without `boardSlug` or with blank `boardSlug`
- **THEN** the tool content names `boardSlug`, no apply is sent, and the catalog is unchanged

#### Scenario: Show passes boardSlug query

- **WHEN** `kanban_show` runs with `boardSlug: "ops"` and `cardId: "a"`
- **THEN** it calls `GET /v1/cards/a?boardSlug=ops`

#### Scenario: Apply tools pass top-level boardSlug

- **WHEN** `kanban_block` runs with `boardSlug: "ops"` and valid block fields
- **THEN** `POST /v1/apply` body includes `boardSlug: "ops"` and the `blockCard` command wire

#### Scenario: Clarify apply passes boardSlug

- **WHEN** `kanban_clarify` runs with `boardSlug: "ops"` and valid triage fields
- **THEN** `POST /v1/apply` body includes `boardSlug: "ops"` and `command: { type: 'specifyTriageCard', input: { … } }` with no `nowIso`

#### Scenario: Decompose apply passes boardSlug

- **WHEN** `kanban_decompose` runs with `boardSlug: "default"` in specify mode
- **THEN** `POST /v1/apply` body includes `boardSlug: "default"` and `command: { type: 'decomposeTriageCard', … }`

#### Scenario: request_triage requires boardSlug

- **WHEN** `kanban_request_triage` runs with blank `boardSlug`
- **THEN** the tool content names `boardSlug` and no apply is sent
