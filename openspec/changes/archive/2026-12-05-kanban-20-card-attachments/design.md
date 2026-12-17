## Context

Slices 1–19 delivered columns through bulk delete. Cards still cannot carry files. Queue §20 adds attachments: service-owned bytes beside root `board-document.json`, metadata on the card, board setting size cap, agent add/read tools, and GC on remove/delete.

Living counts **after slice 19** (this change’s baseline): `APPLY_TYPES` length **28**, `BoardCommand` primitives **26**, plugin tools **12**, capabilities `['sessions','prompt','model']`, sole writer = host service, multi-board catalog in root `board-document.json`, `deleteCard` replaces the journal. Specs still stating older counts in earlier sections are superseded by the post-19 requirements; this change updates them to **30 / 28 / 14**.

Constraints: no hardcodes / implicit defaults / unapproved numeric defaults for `maxAttachmentBytes`; foreign dirty never staged; guests only via `host.serviceRequest` + `boardSlug`; bytes never in `host.storage` or board JSON; keep SoT filename at data-dir root.

## Goals / Non-Goals

**Goals:**
- Attach/remove/list/download on panel and page card detail; board setting `maxAttachmentBytes`.
- Service FS under `attachments/<id>`; metadata `{ id, name, relativePath, byteLength }`; computed absolute paths for consumers.
- `POST/GET /v1/attachments` + apply types `setMaxAttachmentBytes` / `removeCardAttachment` (`APPLY_TYPES` 28→**30**; primitives 26→**28**).
- Plugin tools `kanban_attach` / `kanban_attachment_read`; `kanban_show` lists attachments (12→**14** tools). No new manifest capabilities.
- Serialized GC on remove/`deleteCard`/startup; optional `gcWarning` after successful catalog commit if unlink fails.

**Non-Goals:**
- Numeric default for `maxAttachmentBytes`; MIME/AV; shared blobs across cards; relocating SoT; new manifest capabilities; inventing upload size caps beyond the board setting; push/PR/worktree.

## Decisions

### 1. Path model and containment

```
relativePath (persisted) = "attachments/" + id     // forward slashes only
absolutePath (computed)  = path.resolve(dataDir, relativePath)
root = path.resolve(dataDir)
rel = path.relative(root, absolutePath)
OK iff !rel.startsWith('..') && !path.isAbsolute(rel)
```

Clients never supply paths. Fail → `Attachment path escapes data directory`.

Attachment `id` alphabet: same as card ids (no `/`, `\\`, or `.` path segments). Parse invariant: globally unique `id` across catalog; `relativePath === 'attachments/' + id`; non-negative integer `byteLength`. Malformed document rejected on deserialize.

### 2. Size setting validation

- `BoardState.maxAttachmentBytes?: number` — positive integer bytes; omit when unset; clear with `null`.
- Compare **decoded** byte length only.
- Unset attach → `Board setting maxAttachmentBytes is required before attaching files`.
- Over limit → `Attachment exceeds maxAttachmentBytes (<n>)`.
- Equal to limit succeeds. Zero-byte file allowed when setting ≥ 0 is satisfied (setting must still be set and positive; zero-byte ≤ any positive setting).
- Apply `setMaxAttachmentBytes` input: JSON number that is a finite positive integer, or `null` to clear. Reject with exact messages:
  - not number/null → `maxAttachmentBytes must be a positive integer or null`
  - `0`, negative, non-integer, `NaN`, `±Infinity` → `maxAttachmentBytes must be a positive integer or null`
  - unknown input keys → `Invalid apply wire`
- No code/UI default number.

### 3. HTTP + apply

```
POST /v1/attachments
  body keys only: { boardSlug, cardId, name, contentBase64 }
  service injects nowIso + new attachment id (guest MUST NOT send nowIso/id)
  → strict base64 decode → check setting → write bytes to attachments/<id>
  → if writeDocument fails: unlink the new file (rollback), return 500 with error; no card change
  → else 200 { attachment:{id,name,relativePath,byteLength,absolutePath}, board, events }

GET /v1/attachments/:attachmentId?boardSlug=&cardId=
  → 200 { id,name,relativePath,byteLength,absolutePath,contentBase64 }

GET /v1/cards/:id?boardSlug=  (show JSON)
  → include attachments?: [{ id, name, relativePath, byteLength, absolutePath }, ...]
     omit key when absent/empty; order = card array order

POST /v1/apply types += setMaxAttachmentBytes, removeCardAttachment  // length 30
```

`removeCardAttachment` wire input `{ id, attachmentId }` only. Missing attachment → `Attachment not found: <attachmentId>`.

Strict base64: alphabet + padding rules of standard base64; empty string decodes to zero-length bytes (allowed). Whitespace-only / illegal chars / bad padding → `Invalid contentBase64` (no write). Name blank → `Attachment name is required`; controls/newline → `Attachment name contains control characters`.

Bearer on all routes. Cross-board / wrong card → 404. Attachment HTTP and apply share `enqueue` mutex with dispatcher. Catalog remains one `writeDocument` of the full catalog JSON (board + events together) — living single-file SoT; no separate event file.

Events stamped with service-injected `nowIso` and contiguous `seq` via existing append helpers (same as other apply mutations). Guest-supplied `nowIso` rejected (`Invalid apply wire` / attach route equivalent).

### 4. Domain

- `BoardCommand` += `setMaxAttachmentBytes`, `removeCardAttachment` (26→28).
- Pure remove strips one attachment + emits `card.attachment_removed`.
- `deleteCard` drops the task (attachments go with it); service snapshots pre-delete `{ id, relativePath }[]` for GC.
- Events: `card.attachment_added`, `card.attachment_removed`, `board.max_attachment_bytes_set`.
- Domain never imports FS.
- Canonical task JSON: `attachments` key after existing card fields when present; omit when empty; reject unknown attachment object keys; reject empty array (omit instead).

### 5. GC

Under `enqueue` (after successful `writeDocument`):

1. Candidates = removed attachment `{ id, relativePath }` from this job.
2. Re-scan **all boards** for any `CardAttachment` with that `id`.
3. Unlink only if zero refs **and** `relativePath === 'attachments/' + id` **and** containment OK. Mismatch → `gcWarning`, do not unlink.
4. Missing file = ok (no warning). Unlink OS failure → success response with `gcWarning` naming the path.
5. **Startup:** after catalog load, before accepting HTTP, one orphan pass: list only **regular files** whose basename is a valid attachment id directly under `attachments/` (no recursion into subdirs; **do not follow or delete symlinks or directories**). Containment check each path. Unref’d → unlink. `attachments/` missing → create nothing yet (lazy on first attach); if present but unreadable → service starts and surfaces a startup warning in logs (does not refuse listen) — orphan pass skipped until next restart after fix.
6. Attach writeDocument failure already rolled back the new file (Decision 3); startup orphan is backup for crash between write and document commit.

Bulk delete: each successful `deleteCard` runs this helper; `gcWarning` does **not** put the card on the failure list (delete remains success); UI may show warning text separately; batch continues.

### 6. Agent + UI

- Tools **14** locked ids: living twelve + `kanban_attach` + `kanban_attachment_read`; required non-blank `boardSlug`.
- Show line (append order): `Attachment: <name> | <absolutePath> | <byteLength> | <id>`
- Detail `section.card-attachments` on panel/page; hidden during description edit; settings field empty = unset.
- Download: GET → decode; if decoded length ≠ `byteLength` → UI error; else save as `name` with `application/octet-stream`.
- Dispatcher: `wakeModeAfterApply` for `setMaxAttachmentBytes` and `removeCardAttachment` → `neither`. Attachment HTTP does not call wake.

### 7. Spec map

New: `card-attachments`.  
Modify: `board-service` (primary APPLY_TYPES list 30 + routes), `board-persistence` (primitives 28 + serialization), `agent-board-tools` (14 tools + show JSON), `bulk-card-actions` (`gcWarning` not a failure), `multi-board`, `board-dispatcher` (no wake), `board-columns`, `card-editing`, `board-filters` (explicit non-search of attachment fields), `live-board` (explicit non-badge).

## Risks / Trade-offs

- [Orphan after crash between file write and writeDocument] → Rollback unlink on document failure; startup orphan GC for hard crash.
- [Base64 ~33% wire inflation] → Limit uses decoded length.
- [Large base64 in tool content] → Queue requires read; no unapproved cap.
- [Duplicate names] → Allowed; key by attachment id.
- [Sandbox download limits] → Still show absolutePath text.
- [Prefix containment bugs] → Use `path.relative` rule above, not string prefix.

## Migration Plan

No data migration. `attachments/` created on first successful attach (`mkdir`). Rollback: remove routes/tools/UI; leftover files under `attachments/` are inert orphans.

## Open Questions

None.
