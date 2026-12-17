## MODIFIED Requirements

### Requirement: Agent APPLY_TYPES count twenty-eight

Plugin agent board tools MUST recognize service `APPLY_TYPES` length thirty including `deleteCard`, `setMaxAttachmentBytes`, and `removeCardAttachment`. Documentation for agent apply coverage MUST state thirty types after kanban-20.

#### Scenario: Agent tool allowlist includes deleteCard type

- **WHEN** agent apply validation compares command type to `APPLY_TYPES`
- **THEN** `deleteCard` is a listed apply type

#### Scenario: Apply types length documented as thirty

- **WHEN** agent-board-tools documentation of apply coverage is inspected after kanban-20
- **THEN** it states thirty APPLY_TYPES including the two attachment commands

---

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these fourteen tool ids: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`, `kanban_clarify`, `kanban_decompose`, `kanban_attach`, and `kanban_attachment_read`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`. The plugin and service MUST NEVER call a model or import `src/host/generate.ts`. No new manifest capabilities are required for the two attachment tools.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, or token.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the fourteen locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

---

## ADDED Requirements

### Requirement: kanban_attach tool

`kanban_attach` MUST accept JSON Schema input `{ boardSlug: string, cardId: string, name: string, contentBase64: string }` only, require non-blank `boardSlug.trim()`, and `POST /v1/attachments` with that body. On success, tool content MUST include the attachment id, name, absolute path, and byteLength. On failure (unset limit, over limit, invalid name/base64, missing card/board, discovery errors), content MUST be an error and the board MUST be unchanged.

#### Scenario: Attach succeeds through the service

- **WHEN** `kanban_attach` runs with valid boardSlug, cardId, name, contentBase64 and `maxAttachmentBytes` permits the decoded size
- **THEN** the service stores the file and metadata and tool content includes id, name, absolute path, and byteLength

#### Scenario: Attach failure does not mutate

- **WHEN** `kanban_attach` runs while `maxAttachmentBytes` is unset
- **THEN** tool content is an error naming the required setting and no board document write occurs

---

### Requirement: kanban_attachment_read tool

`kanban_attachment_read` MUST accept `{ boardSlug: string, cardId: string, attachmentId: string }`, require non-blank `boardSlug.trim()`, and `GET /v1/attachments/:attachmentId?boardSlug=&cardId=`. On success, tool content MUST include id, name, absolutePath, byteLength, and contentBase64. On 404 or discovery failure, content MUST be an error with no write.

#### Scenario: Read returns path and bytes

- **WHEN** `kanban_attachment_read` runs for an existing attachment on the named board/card
- **THEN** tool content includes id, name, absolutePath, byteLength, and contentBase64

#### Scenario: Missing attachment fails without write

- **WHEN** `kanban_attachment_read` runs for an unknown attachmentId
- **THEN** tool content is an error and no document write occurs

---

### Requirement: kanban_show lists attachments

After living show blocks, `kanban_show` MUST append one line per attachment in card array order:

`Attachment: <name> | <absolutePath> | <byteLength> | <id>`

When `attachments` is absent or empty, the attachment section MUST be omitted entirely (no header). Absolute paths MUST come from show JSON `absolutePath` fields.

#### Scenario: Show lists attachments in order

- **WHEN** `kanban_show` runs for a card with two attachments
- **THEN** content includes two `Attachment:` lines in array order with name, absolute path, byteLength, and id

#### Scenario: Show omits attachment section when none

- **WHEN** `kanban_show` runs for a card without attachments
- **THEN** content has no `Attachment:` line
