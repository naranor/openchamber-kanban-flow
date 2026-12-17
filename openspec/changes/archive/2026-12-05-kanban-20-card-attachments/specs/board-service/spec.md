## ADDED Requirements

### Requirement: APPLY_TYPES includes attachment commands

`APPLY_TYPES` MUST contain exactly thirty values: the prior twenty-eight (including `deleteCard`) plus `setMaxAttachmentBytes` and `removeCardAttachment`. The primary apply allowlist MUST name both new types. Domain-only helpers MUST NOT be listed unless they are living apply types.

#### Scenario: Apply types length is thirty

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly thirty values including `setMaxAttachmentBytes` and `removeCardAttachment`

---

### Requirement: Attachment HTTP routes beside root SoT

The service MUST keep sole SoT at `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` and MUST serve `POST /v1/attachments` and `GET /v1/attachments/:attachmentId` as specified by `card-attachments`, requiring Bearer on each. Attachment file writes and GC MUST run inside the existing `enqueue` mutex with catalog RMW. Successful mutating attachment POST MUST emit `kanban-flow.board-changed` like apply.

#### Scenario: Root SoT filename unchanged

- **WHEN** an attachment is stored
- **THEN** `board-document.json` still exists at the data-dir root and bytes are under `attachments/`

#### Scenario: Attachment POST emits board-changed

- **WHEN** POST `/v1/attachments` succeeds
- **THEN** a `kanban-flow.board-changed` service event is emitted after the catalog write

---

### Requirement: Card show JSON includes attachment absolute paths

`GET /v1/cards/:id?boardSlug=` MUST include `attachments` as an array of `{ id, name, relativePath, byteLength, absolutePath }` in card order when the card has attachments, and MUST omit the key when absent or empty. Absolute paths MUST be computed with the containment rule from `card-attachments`.

#### Scenario: Show JSON lists attachments with absolutePath

- **WHEN** a card has one attachment and GET cards is called
- **THEN** the JSON includes that attachment’s `absolutePath` and omits content bytes

---

### Requirement: setMaxAttachmentBytes and removeCardAttachment wire

Guest `setMaxAttachmentBytes` wire MUST be `{ boardSlug, command: { type: 'setMaxAttachmentBytes', input: { maxAttachmentBytes: number | null } } }` with no guest `nowIso`. Guest `removeCardAttachment` wire MUST be `{ boardSlug, command: { type: 'removeCardAttachment', input: { id, attachmentId } } }` only. Invalid wire MUST return 400 `Invalid apply wire`.

#### Scenario: removeCardAttachment rejects extra keys

- **WHEN** apply sends `removeCardAttachment` with an extra input key
- **THEN** the response is 400 `Invalid apply wire` and the board is unchanged

---

### Requirement: deleteCard triggers attachment GC

After a successful `deleteCard` catalog replace write, the service MUST run the shared attachment GC helper from `card-attachments` for the deleted card’s pre-mutate attachment ids. Optional `gcWarning` MUST NOT change the success status of the delete response.

#### Scenario: Delete card GCs orphaned files

- **WHEN** `deleteCard` removes a card whose sole-ref attachments exist on disk
- **THEN** those files are unlinked after the catalog write and the delete response remains successful
