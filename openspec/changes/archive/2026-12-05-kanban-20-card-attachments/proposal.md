## Why

Cards need file attachments accessible to both humans and agents. Bytes must stay in the service data directory while cards store only metadata; this also needs board-level size enforcement, safe cleanup on remove/delete, guest access via the host service, and agent add/read tools. That keeps files inside the board workflow with consistent lifecycle across UI, agents, and every board. Locked slice-11/15/19 notes keep root `board-document.json`, sole-writer service, and delete GC obligations.

## What Changes

**Card attachments + service file store**
- From: No attachment fields, routes, or FS files under the service data dir.
- To: `CardAttachment { id, name, relativePath, byteLength }` on cards; bytes at `$OPENCHAMBER_SERVICE_DATA_DIR/attachments/<id>` beside root SoT; `POST/GET /v1/attachments` (Bearer, boardSlug-scoped, strict base64 JSON); computed absolute paths for show/read/UI; remove via apply; every `deleteCard` GC across catalog; startup orphan pass; success may include `gcWarning` on unlink failure; events `card.attachment_added|removed` and `board.max_attachment_bytes_set`.
- Reason: Queue 20 + slice-15 root SoT + slice-19 delete cleanup.
- Impact: Non-breaking additive; dual-surface UI; service + plugin rebuild.

**Board setting `maxAttachmentBytes` + agent tools**
- From: Twelve plugin tools; APPLY_TYPES length 28 (incl. `deleteCard`); BoardCommand primitives 26; no attachment size setting.
- To: Optional positive `maxAttachmentBytes` (bytes); unset refuses attach with exact message; over-limit (decoded bytes only) refuses without write; APPLY_TYPES **30** (`setMaxAttachmentBytes`, `removeCardAttachment`); BoardCommand primitives **28**; fourteen tools (`kanban_attach`, `kanban_attachment_read`); `kanban_show` lists attachments. No numeric default installed. Attachment apply types MUST NOT wake the dispatcher.
- Reason: Queue size rule + agent add/read + living apply/tool counts.
- Impact: Domain/store/service/plugin/UI/tests; no new manifest capabilities.

## Capabilities

### New Capabilities
- `card-attachments`: Persist metadata only; store bytes under `attachments/<id>` beside root SoT; Bearer + board/card scoped upload/download; reject unset limits, invalid names, invalid base64, path escape, and oversized decoded content with no mutation; exact add/remove/read, events, panel/page UI parity (detail section), delete+startup GC, and `gcWarning` semantics. Owns FS/routes/agent attach-read behavior contracts that specs delta into related capabilities.

### Modified Capabilities
- `board-service`: Exact upload/download wire; Bearer 401; cross-board/card mismatch 404; APPLY_TYPES 28→30 including both new types in the primary apply list; enqueue mutex for attach/GC/startup orphan; keep root `board-document.json`; optional `gcWarning` after successful catalog commit.
- `board-persistence`: `attachments[]` + optional `maxAttachmentBytes`; serialize `id/name/relativePath/byteLength` never content bytes; canonical key order + malformed reject; events; primitives 26→28; delete prune covers attachment kinds.
- `agent-board-tools`: Exactly fourteen ids (add `kanban_attach`, `kanban_attachment_read`); required non-blank `boardSlug`; attach success content includes id/name/absolutePath/byteLength; read success also includes contentBase64; `kanban_show` one deterministic line per attachment.
- `bulk-card-actions`: Each successful sequential `deleteCard` runs shared catalog-wide GC; later failures do not roll back earlier cleanup; unlink failure → committed catalog + optional `gcWarning`.
- `multi-board`: boardSlug on attachment routes; cross-board forbidden; GC must not unlink while another board still refs the id; root SoT filename unchanged.
- `board-dispatcher`: `setMaxAttachmentBytes` and `removeCardAttachment` MUST NOT enqueue claim/stale; attachment HTTP mutates under the same catalog mutex as apply/dispatcher.
- `board-columns`: Dual-surface attachment controls added to the exhaustive interactive inventory and count scenarios.
- `card-editing`: `section.card-attachments` in card-detail view mode (list/add/remove/download); busy/error states; controls hidden while description edit mode is active.
- `board-filters`: Explicit non-change — search still matches title/description only (attachment name/path not searched).
- `live-board`: Explicit non-change — attachment events ride existing `board-changed` reload; they do not affect unread badge, session snapshots, or live-status.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/plugin`, `src/ui`, panel CSS, tests; rebuild `panel/*`, `service/main.js`, `plugin/index.js`.
- Slice lineage: 11 sole writer + show; 15 root SoT; 19 delete GC obligation.
- Non-goals: numeric default for `maxAttachmentBytes`; bytes in storage/JSON; relocating SoT; shared blobs across cards; MIME/AV; new manifest caps; foreign dirty staging; push/PR/worktree.
