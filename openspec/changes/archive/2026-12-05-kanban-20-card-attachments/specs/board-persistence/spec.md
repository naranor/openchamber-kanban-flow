## ADDED Requirements

### Requirement: Attachment and maxAttachmentBytes fields round-trip

`BoardState` MUST parse/serialize optional `maxAttachmentBytes` as a positive integer (omit when unset). `TaskCard` MUST parse/serialize optional `attachments` as a non-empty array of objects with exactly keys `id`, `name`, `relativePath`, `byteLength` (string, string, string, non-negative integer). Canonical task key order MUST place `attachments` after living card fields when present. Empty arrays MUST be rejected on parse (callers omit the key). Unknown attachment keys MUST be rejected. Content bytes MUST never appear in serialize output. `relativePath` MUST equal `attachments/<id>`.

#### Scenario: maxAttachmentBytes round-trips

- **WHEN** a board with `maxAttachmentBytes: 4096` is serialized then parsed
- **THEN** the value is preserved and omitted boards lack the key

#### Scenario: Malformed attachment rejected

- **WHEN** parse receives an attachment object with an unknown key or empty `attachments: []`
- **THEN** parse fails and does not return a board

---

### Requirement: Attachment BoardCommand primitives

`BoardCommand` primitives MUST include `setMaxAttachmentBytes`, `addCardAttachment`, and `removeCardAttachment` (twenty-nine primitives total with the prior twenty-six). `addCardAttachment` MUST be domain/service-internal only (not an `APPLY_TYPES` guest wire), accepting `{ id, attachmentId, name, relativePath, byteLength, nowIso }`. `setMaxAttachmentBytes` MUST accept `{ maxAttachmentBytes: number | null, nowIso }`, set or omit the board field, and append `board.max_attachment_bytes_set`. `removeCardAttachment` MUST accept `{ id, attachmentId, nowIso }` and behave per `card-attachments`. These commands MUST stamp events with contiguous `seq` via living append helpers. `CardEvent` MUST exclude board-only `board.max_attachment_bytes_set`.

#### Scenario: Primitives count is twenty-nine

- **WHEN** `BoardCommand` discriminant variants are counted
- **THEN** there are exactly twenty-nine including the three attachment-related commands

#### Scenario: setMaxAttachmentBytes clears with null

- **WHEN** `setMaxAttachmentBytes` runs with `maxAttachmentBytes: null`
- **THEN** the board omits `maxAttachmentBytes` and a `board.max_attachment_bytes_set` event records `null`

#### Scenario: Non-positive maxAttachmentBytes rejected

- **WHEN** `setMaxAttachmentBytes` runs with `0`, a negative number, a non-integer, `NaN`, or `Infinity`
- **THEN** the command fails with `maxAttachmentBytes must be a positive integer or null` and the board is unchanged

---

### Requirement: Attachment events parse serialize and delete prune

Event parse/serialize MUST accept `card.attachment_added` and `card.attachment_removed` with required fields `cardId`, `attachmentId`, `name`, `relativePath`, `byteLength`, plus living contiguous `seq` and `timestamp` (service-injected `nowIso`). This slice MUST NOT add an event UUID `id` field. Parse MUST strip unknown keys. `deleteCard` prune MUST drop these kinds when `cardId` matches the deleted id (covered by living cardId prune). Timeline labels MUST render the new kinds.

#### Scenario: Attachment events round-trip

- **WHEN** `card.attachment_added` and `card.attachment_removed` are serialized then parsed
- **THEN** required fields are preserved and extras are stripped

#### Scenario: deleteCard prunes attachment events

- **WHEN** `deleteCard` runs for a card that had attachment events
- **THEN** no remaining event cites that card id in `cardId`
