# card-attachments Specification

## Purpose

Persist card file attachments as metadata-only catalog records while storing bytes under `$OPENCHAMBER_SERVICE_DATA_DIR/attachments/<id>` beside root `board-document.json`. Enforce optional board `maxAttachmentBytes` (unset refuses attach; no numeric default), Bearer-scoped POST/GET routes, dual-surface detail UI (add/remove/download), delete/startup GC with optional `gcWarning`, and agent attach/read tools.

## Requirements

### Requirement: Card attachment metadata without content bytes

`TaskCard` MUST support optional `attachments?: readonly CardAttachment[]` where each `CardAttachment` is `{ readonly id: string; readonly name: string; readonly relativePath: string; readonly byteLength: number }`. `relativePath` MUST equal `attachments/<id>` with forward slashes. `byteLength` MUST be a non-negative integer equal to the decoded byte count at attach time. Board JSON and `host.storage` MUST NEVER store file content bytes. When the array would be empty, the `attachments` key MUST be omitted.

#### Scenario: Metadata round-trips without bytes

- **WHEN** a card has one attachment `{ id, name, relativePath, byteLength }` and the catalog is serialized then parsed
- **THEN** those four fields are preserved and no content bytes appear in the JSON

#### Scenario: Empty attachments key omitted

- **WHEN** the last attachment is removed from a card
- **THEN** the persisted card omits the `attachments` key

---

### Requirement: Service stores bytes beside root board-document.json

Attachment bytes MUST be written only under `$OPENCHAMBER_SERVICE_DATA_DIR/attachments/<id>` as a regular file beside root `board-document.json`. The service MUST generate `id` (same alphabet as card ids; no path separators). Client-supplied paths MUST be rejected. Absolute consumer paths MUST be `path.resolve(dataDir, relativePath)` after a containment check using `path.relative` that rejects `..` and absolute relatives. Escape MUST yield exact message `Attachment path escapes data directory` with no read or write.

#### Scenario: Bytes live under attachments beside SoT

- **WHEN** an attach succeeds for id `a1`
- **THEN** file `$OPENCHAMBER_SERVICE_DATA_DIR/attachments/a1` exists and `board-document.json` remains at the data-dir root without content bytes

#### Scenario: Corrupted relativePath fails containment on read

- **WHEN** persisted metadata has `relativePath` that resolves outside `path.resolve(dataDir)` and GET attachment runs
- **THEN** the response fails with `Attachment path escapes data directory` and no file bytes are returned

---

### Requirement: maxAttachmentBytes board setting

`BoardState` MUST support optional `maxAttachmentBytes?: number` as a positive integer (bytes). Unset MUST omit the key. Attach MUST compare **decoded** byte length only. When unset, attach MUST fail with exact message `Board setting maxAttachmentBytes is required before attaching files` and MUST NOT write FS or change the card. When set and decoded length is greater than the setting, attach MUST fail with exact message `Attachment exceeds maxAttachmentBytes (<n>)` where `<n>` is the setting, with no FS write and no card change. Decoded length equal to the setting MUST succeed. Changing the setting MUST NOT rewrite or delete existing files. No numeric default MAY be installed in code, specs as a required value, or UI prefills.

#### Scenario: Unset setting refuses attach

- **WHEN** `maxAttachmentBytes` is unset and attach is attempted
- **THEN** the response error is `Board setting maxAttachmentBytes is required before attaching files` and no file or card change occurs

#### Scenario: Over-limit refuses without write

- **WHEN** `maxAttachmentBytes` is `10` and decoded content length is `11`
- **THEN** the error is `Attachment exceeds maxAttachmentBytes (10)` and no file or card change occurs

#### Scenario: Exact limit succeeds

- **WHEN** `maxAttachmentBytes` is `10` and decoded content length is `10`
- **THEN** the attachment is stored and the card gains the metadata record

---

### Requirement: Attachment name and base64 validation

Attachment `name` MUST be trimmed; blank after trim MUST fail with `Attachment name is required`. Names containing U+0000–U+001F or U+007F MUST fail with `Attachment name contains control characters`. Validation MUST run before decode/write. Duplicate names on one card MUST be allowed; remove and read MUST key by `attachmentId`. `contentBase64` MUST be strict standard base64; illegal alphabet, bad padding, or whitespace-only MUST fail with `Invalid contentBase64` and no write. Empty string MUST decode to zero-length bytes and is allowed when the size setting permits.

#### Scenario: Blank name rejected before write

- **WHEN** attach is called with name `"  "`
- **THEN** the error is `Attachment name is required` and no file is written

#### Scenario: Duplicate names allowed distinct ids

- **WHEN** two attaches use the same name on one card
- **THEN** both records exist with distinct ids and remove by id affects only one

#### Scenario: Invalid base64 rejected

- **WHEN** `contentBase64` is `%%%`
- **THEN** the error is `Invalid contentBase64` and no file or card change occurs

#### Scenario: Empty base64 is zero-length file

- **WHEN** `contentBase64` is `""` and `maxAttachmentBytes` is set to a positive integer
- **THEN** attach succeeds with `byteLength` 0

---

### Requirement: Upload and download HTTP routes

The service MUST expose `POST /v1/attachments` with JSON body keys only `{ boardSlug, cardId, name, contentBase64 }` and `GET /v1/attachments/:attachmentId?boardSlug=&cardId=`. Both MUST require Bearer (401 without). Service MUST inject `nowIso` and attachment `id` (guest MUST NOT send them). Successful POST MUST write the file, append metadata and `card.attachment_added`, persist via the single catalog write helper, and return `{ attachment: { id, name, relativePath, byteLength, absolutePath }, board, events }`. If `writeDocument` fails after file write, the service MUST unlink the new file and return an error with no card change. Successful GET MUST return `{ id, name, relativePath, byteLength, absolutePath, contentBase64 }`. Unknown/archived board, missing card, or attachment not on that card/board MUST 404. Cross-board access MUST leave other boards unchanged.

#### Scenario: Bearer required on attachment routes

- **WHEN** POST or GET attachment is called without a valid Bearer token
- **THEN** the response status is 401 and no document or attachment file is written

#### Scenario: Successful attach returns absolute path

- **WHEN** POST `/v1/attachments` succeeds
- **THEN** the response includes `attachment.absolutePath` equal to the resolved path under the data dir and the card lists the new metadata

#### Scenario: WriteDocument failure rolls back file

- **WHEN** file bytes were written but catalog `writeDocument` fails
- **THEN** the new file is unlinked, the card is unchanged, and an error is returned

#### Scenario: Successful attach response shape and event

- **WHEN** POST `/v1/attachments` succeeds for a card
- **THEN** the body includes `attachment` with id/name/relativePath/byteLength/absolutePath, the updated `board` and `events`, and `events` contains `card.attachment_added` for that attachment

#### Scenario: Missing card returns 404

- **WHEN** POST `/v1/attachments` uses a cardId absent from the named board
- **THEN** the status is 404 and no attachment file is written

#### Scenario: Attachment on wrong card returns 404

- **WHEN** GET `/v1/attachments/:id` names a boardSlug/cardId that does not own that attachment
- **THEN** the status is 404 and no catalog write occurs

---

### Requirement: Remove attachment apply and events

`removeCardAttachment` MUST accept `{ id, attachmentId, nowIso }`, remove that record, append `card.attachment_removed` with `{ cardId, attachmentId, name, relativePath, byteLength }`, and omit `attachments` when empty. Missing card MUST throw `Card not found: <id>`. Missing attachment MUST throw `Attachment not found: <attachmentId>`. Guest wire MUST be `{ boardSlug, command: { type: 'removeCardAttachment', input: { id, attachmentId } } }` only. `setMaxAttachmentBytes` MUST append `board.max_attachment_bytes_set`. `card.attachment_added` MUST include `{ cardId, attachmentId, name, relativePath, byteLength }`.

#### Scenario: Remove drops record and emits event

- **WHEN** `removeCardAttachment` runs for an existing attachment
- **THEN** the card no longer lists it and a `card.attachment_removed` event is appended

#### Scenario: Missing attachment exact error

- **WHEN** `removeCardAttachment` runs with unknown `attachmentId`
- **THEN** the error is `Attachment not found: <attachmentId>` and the board is unchanged

---

### Requirement: Refcount GC after remove and deleteCard

After a successful catalog write for `removeCardAttachment` or `deleteCard`, the service MUST, under the same `enqueue` mutex, re-scan all boards for remaining refs to each removed attachment id and unlink the file only when zero refs remain and `relativePath === 'attachments/' + id` and containment holds. Mismatch MUST set optional `gcWarning` and MUST NOT unlink. Missing file MUST be silent success. Unlink OS failure MUST keep the catalog committed and return success with `gcWarning`. `deleteCard` MUST snapshot attachment ids before removal so GC runs for that card. Startup, after catalog load and before accepting HTTP, MUST orphan-GC only regular files whose basename is a valid attachment id directly under `attachments/` (no symlink/directory deletes; no recursion).

#### Scenario: Last ref unlinks file

- **WHEN** the only card referencing attachment `a1` is deleted or the attachment is removed
- **THEN** `$DATA_DIR/attachments/a1` is unlinked after the catalog write

#### Scenario: Remaining ref keeps file

- **WHEN** GC runs for id `a1` but another board’s card still references `a1`
- **THEN** the file remains on disk

#### Scenario: Unlink failure returns gcWarning

- **WHEN** catalog commit succeeded and unlink fails
- **THEN** the HTTP/apply response is success with `gcWarning` naming the path

#### Scenario: Startup orphan GC deletes unreferenced regular file

- **WHEN** `$DATA_DIR/attachments/orphan1` exists as a regular file with no catalog refs and the service starts
- **THEN** that file is unlinked before HTTP accepts requests

#### Scenario: Startup GC skips symlinks and directories

- **WHEN** `attachments/` contains a symlink or subdirectory at startup
- **THEN** those entries are not deleted by orphan GC

#### Scenario: Startup GC keeps referenced file

- **WHEN** a regular file under `attachments/` matches an id still referenced by any board
- **THEN** startup orphan GC leaves that file in place

---

### Requirement: Dual-surface attachment UI

Both panel and page MUST show `section.card-attachments` in card-detail view mode listing name, byteLength, and id; offer Add (file → base64 → POST attachments), Remove (confirm → `removeCardAttachment`), and download/open via GET (filename = `name`, type `application/octet-stream`; decoded length mismatch → UI error). Edit mode MUST omit the section. Board settings MUST expose an empty text field for `maxAttachmentBytes` (empty = unset) with no numeric placeholder default. Busy and exact error states MUST surface on the detail section. Attachment metadata only appears in `BoardState` — never content bytes.

#### Scenario: Panel and page both show attachment section

- **WHEN** a card with attachments is opened on panel and on page
- **THEN** each surface shows `section.card-attachments` with the same records

#### Scenario: Edit mode hides attachments

- **WHEN** card detail is in description edit mode
- **THEN** `section.card-attachments` is not mounted

#### Scenario: Unset limit error surfaces in UI

- **WHEN** the user adds a file while `maxAttachmentBytes` is unset
- **THEN** `section.card-attachments` shows `Board setting maxAttachmentBytes is required before attaching files` and the board is unchanged

#### Scenario: Download length mismatch errors

- **WHEN** GET returns `contentBase64` whose decoded length differs from `byteLength`
- **THEN** the UI shows an error and does not save a download file

#### Scenario: maxAttachmentBytes settings field wires apply

- **WHEN** the user enters a positive integer in the empty `maxAttachmentBytes` settings field and saves on panel or page
- **THEN** the surface applies `setMaxAttachmentBytes` with that number; clearing the field applies `null`; invalid input shows an exact error and does not apply

### Requirement: Attachments preserve goal fields

Attach and remove attachment commands MUST preserve goal, tenant, and pin fields on the card.

#### Scenario: Attach preserves goal

- **WHEN** a file is attached to a card with `goal: true`
- **THEN** the card still has `goal: true`

### Requirement: Remove attachment uses the chrome confirm

Remove on an attachment MUST open the `surface-form-chrome` confirm dialog and MUST NOT call `window.confirm`. The dialog MUST include the attachment name. Cancel MUST NOT call `removeCardAttachment`. Confirm MUST run the living remove apply. Download and add behavior MUST stay unchanged.

#### Scenario: Remove names the attachment

- **WHEN** the user activates Remove on an attachment named `notes.txt`
- **THEN** a chrome confirm dialog includes `notes.txt` and `window.confirm` is not called

#### Scenario: Cancel keeps the attachment

- **WHEN** the user cancels that dialog
- **THEN** `removeCardAttachment` does not run and the attachment remains

### Requirement: Attachment file input is labeled

The attachment file picker MUST have an accessible name via a visible label or `aria-label`. It MUST NOT be an unlabeled file input.

#### Scenario: File input has a name

- **WHEN** card attachments controls are painted
- **THEN** the file input exposes an accessible name

---

### Requirement: Attachment errors use error-text alerts

Attachment error messages MUST use `var(--oc-error-text)` and `role="alert"` per surface-form-chrome. Remove attachment MUST continue to use the chrome confirm helper (not `window.confirm`).

#### Scenario: Remove still uses chrome confirm

- **WHEN** the user removes an attachment
- **THEN** a chrome confirm dialog is shown and `window.confirm` is not called

### Requirement: Done turn lists root attachment paths

An origin done turn MUST list attachment paths only for the subscription root, in stored attachment order. Each line MUST be the string returned by `attachmentAbsolutePath(dataDir, relativePath)`. Paths for descendant cards MUST NOT be included. When `attachmentAbsolutePath` throws `Attachment path escapes data directory`, that done event MUST NOT be claimed and MUST NOT be sent.

#### Scenario: Root file path is absolute and contained

- **WHEN** root `c1` has attachment `a1` with `relativePath` `attachments/a1` and the root is completed
- **THEN** the single done prompt contains the absolute path of `attachments/a1` under the service data dir and does not contain a child card's attachment path

#### Scenario: Escaping metadata does not send

- **WHEN** the root attachment `relativePath` resolves outside the data dir
- **THEN** `sessions.send` is not called for that done event and the seq is not added to `originDeliveredSeqs`
