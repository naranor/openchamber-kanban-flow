## Design Summary

Slice 20 (`kanban-20-card-attachments`) adds **file attachments** on cards for both panel and page, plus agent tools to **add** and **read** attachments.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 20. Locked downstream obligations from earlier slices:

- **09**: attachment and agent attachment actions extend the event journal (new card-scoped kinds; still boardSlug-scoped inside the catalog).
- **11**: sole writer = host service; guests never write `host.storage` for board SoT; plugin discovers via `OPENCHAMBER_SERVICE_DATA_DIR`/`listen.json` + Bearer; show context grows.
- **15**: root SoT filename stays `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` (catalog `{ boards: [...] }`); attachment **bytes** live **beside** that file under the data-dir root — not inside JSON, not under a relocated SoT path.
- **19**: every `deleteCard` path (detail, bulk sequential apply, any future caller) MUST strip attachment refs for the deleted card and GC on-disk files that no longer have any remaining refs across the **entire catalog**. Bulk delete gets **no** separate attachment path: each successful `deleteCard` in the batch cleans that card’s refs + GC; a later card failure does not roll back earlier GC.

Queue rules that stay literal:

- Card stores **name** and **path** — clarified below as persisted `relativePath` plus computed absolute path for consumers.
- Service writes bytes into its data directory.
- Agent `kanban_show` context includes **name** and **absolute path**.
- Removing an attachment removes the card record; the file on disk is deleted only when **no records remain** pointing at it.
- One-file size is limited by a **number written in the board setting**; over-limit files are not saved and the card is unchanged.
- Bytes are **never** written into `host.storage` or into the board JSON document.
- Agent tools are added for **adding** and **reading** attachments.

**Non-normative recommendation (not installed):** approving a concrete default such as `5242880` (5 MiB) for `maxAttachmentBytes` would reduce oversized-upload risk. Queue states no number. This slice ships the setting field and enforcement when set; it does **not** encode that number anywhere in code, specs, UI prefills, or implicit defaults.

## Alternatives Considered

### Alternative A: Service-owned bytes beside root SoT + card metadata refs (chosen)

- **Approach**: Keep `board-document.json` at data-dir root. Store files under `$OPENCHAMBER_SERVICE_DATA_DIR/attachments/<attachmentId>` (opaque id; no user path segments). Card holds `attachments[]` of `{ id, name, relativePath, byteLength }`. Service resolves absolute path for show/read/UI via `path.resolve(dataDir, relativePath)` with a containment check under `dataDir`. Dedicated authenticated JSON routes for upload/download (base64). Domain/apply mutate metadata + events; service FS layer writes/unlinks bytes under the existing service `enqueue` serial mutex. Guest uses `host.serviceRequest`; plugin uses listen discovery.
- **Pros**: Honors slice-11/15 root SoT; no bytes in JSON/storage; multi-board via `boardSlug`; delete can GC by scanning remaining refs; matches queue.
- **Cons**: New HTTP routes and FS adapter; absolute path computed at read time.
- **Why it won**: Only option that satisfies queue + locked archive notes without inventing a second SoT.

### Alternative B: Base64 blobs inside board JSON / host.storage

- **Approach**: Encode file bytes into card fields or storage values.
- **Pros**: No FS layer.
- **Cons**: Directly violates queue (“bytes not in host.storage / board JSON”) and early-slice guest size caps.
- **Why not chosen**: Forbidden by queue and goals design.

### Alternative C: Per-board subdirectory as SoT with attachments nested under boards/

- **Approach**: Split catalog into `boards/<slug>/…`; root file becomes an index only.
- **Pros**: Natural per-board FS layout.
- **Cons**: Relocates or hollows out root `board-document.json` — conflicts with slice-11/15 obligation that 15/20 keep that filename as the living catalog SoT at data-dir root.
- **Why not chosen**: Locked obligation.

## Agreed Approach

Alternative A. Attachments are opaque files under `attachments/` beside root `board-document.json`. Metadata lives on the card inside the catalog JSON. Guests and agents never touch the filesystem; they call the service. Size enforcement uses board setting `maxAttachmentBytes` when present; when absent, attach is refused with an exact message (intentional product clarification of queue “limited by a number written in the board setting” — unset means no number is written, so attach cannot proceed; no invented default). `deleteCard` and explicit remove-attachment both participate in serialized refcounting GC.

## Key Decisions

### Path wording (queue “name and path”)

- **Persisted in board JSON only:** `relativePath` = `attachments/<id>` (forward slashes). Never client-supplied; never absolute; never `..`.
- **Computed for consumers (show, read tool, GET response, UI):** `absolutePath = path.resolve(dataDir, relativePath)`, then MUST verify the resolved path is inside `path.resolve(dataDir)` (containment). If containment fails → exact error `Attachment path escapes data directory`; no FS read/write.
- Clients MUST NOT send absolute paths or relative paths other than by id. Queue “path on the card” = the persisted relative path field; queue “absolute path” in agent context = the computed consumer field.

### Metadata model

- `TaskCard.attachments?: CardAttachment[]` where `CardAttachment = { id: string, name: string, relativePath: string, byteLength: number }`.
- `id` opaque, service-generated (same alphabet as card ids — no path characters `/\\`).
- `name`: after `trim()`, MUST be non-empty; MUST NOT contain U+0000–U+001F or U+007F (control/newline). Exact reject: `Attachment name is required` (blank/whitespace) or `Attachment name contains control characters`. Reject **before** base64 decode / FS write; card, FS, and events unchanged.
- Stored `name` is trimmed. Duplicate `name` values on one card are **allowed**; remove/read always key by `attachmentId`, never by name.
- `relativePath` always `attachments/<id>`.
- `byteLength` = decoded byte count at attach time (observed length, not a limit). Included in parse/serialize, show JSON, GET response, and tool content.
- Multiple attachments per card: array, append order. Omit `attachments` key when empty after last remove.
- No MIME field.

### Board setting `maxAttachmentBytes`

- Optional positive integer on `BoardState` (dispatcher-cap pattern: omit when unset; set via apply; clear with `null`).
- Units: **bytes**.
- Comparison uses **decoded** `Uint8Array.byteLength` only — never the base64 string length.
- When unset: attach MUST fail with exact message `Board setting maxAttachmentBytes is required before attaching files` — card and FS unchanged.
- When set and `byteLength > maxAttachmentBytes`: refuse with exact message `Attachment exceeds maxAttachmentBytes (<n>)` where `<n>` is the setting value — card and FS unchanged.
- Equal to limit (`byteLength === maxAttachmentBytes`) MUST succeed.
- Changing the setting MUST NOT delete or rewrite existing files.
- **No hardcoded default**, no UI prefill number, no silent clamp.

### Wire / service routes (all Bearer-required)

- `POST /v1/attachments` JSON body `{ boardSlug, cardId, name, contentBase64 }` only. Response 200 `{ attachment: { id, name, relativePath, byteLength, absolutePath }, board, events }` (full board+events of that slug as living apply responses do for mutations that return document slices — match living apply success shape for `board`/`events` fields).
- `GET /v1/attachments/:attachmentId?boardSlug=&cardId=` → 200 `{ id, name, relativePath, byteLength, absolutePath, contentBase64 }`.
- `POST /v1/apply` gains two types (living count **28 → 30**):
  - `setMaxAttachmentBytes` wire `{ boardSlug, command: { type: 'setMaxAttachmentBytes', input: { maxAttachmentBytes: number | null } } }` — positive int or null; reject non-positive / non-int with exact living-style parse errors.
  - `removeCardAttachment` wire `{ boardSlug, command: { type: 'removeCardAttachment', input: { id, attachmentId } } }` only — no extra keys. Missing card → `Card not found: <id>`; missing attachment → `Attachment not found: <attachmentId>`.
- Attach-with-bytes is **not** an apply type (keeps base64 out of pure domain).
- Domain `BoardCommand` primitives grow by the two apply commands (**26 → 28** after slice-19’s 26 — confirm against living board-persistence primitive count at implement time; brainstorm locks **+2 apply types → APPLY_TYPES length 30**).
- Strict base64: empty string decodes to zero-length bytes (allowed when setting permits); reject whitespace-only, non-base64 alphabet, bad padding. Exact message `Invalid contentBase64`. No FS write, no card change.
- 401 without Bearer on every new route. Unknown/archived boardSlug or card not on that board → 404 living patterns. Attachment id that exists only on another board → 404 for the requested boardSlug/cardId pair (cross-board forbidden; other boards unchanged).

### Serialization mutex and GC

- All catalog reads that precede a mutate, attachment FS writes, catalog writes, and GC unlinks run inside the existing service `enqueue` serial queue (one job at a time). No parallel catalog RMW.
- Before unlink, re-read the **in-memory catalog state already committed by this job** (post-writeDocument) and confirm zero remaining refs to that `id` across all boards; only then unlink.
- **Crash between catalog commit and unlink:** orphan file may remain. **Startup:** after loading catalog, one orphan-GC pass deletes files under `attachments/` whose ids have zero refs (best-effort; missing file ignore). Contract tests cover concurrent-serialized remove/delete and orphan startup.
- **GC result contract (single choice):** after successful catalog write, HTTP/apply for remove or deleteCard is **success**. If unlink fails, response includes optional `gcWarning: string` naming the path; catalog remains SoT; orphan left for startup/next GC. Missing file on unlink → no warning (idempotent).

### `deleteCard` integration

- Domain `deleteCard` strips `attachments` with the card (gone with the task object) and continues existing prune rules; new event kinds with `cardId` are covered by existing `'cardId' in e && e.cardId === id` prune.
- Service wrapper around every `deleteCard` apply: after successful catalog replace write, GC each `relativePath` that was on the deleted card (from pre-mutate snapshot). Same helper as `removeCardAttachment`.
- Entry points: single-card UI delete, bulk sequential `deleteCard`, any apply caller — all go through service apply → shared GC.
- Tests: delete with zero attachments; delete with N attachments; delete when another card still refs… (v1 never shares files, but GC helper still scans catalog); bulk partial success leaves earlier cards’ files GC’d.

### Events

- `card.attachment_added` `{ cardId, attachmentId, name, relativePath, byteLength }`
- `card.attachment_removed` `{ cardId, attachmentId, name, relativePath, byteLength }`
- `board.max_attachment_bytes_set` `{ maxAttachmentBytes: number | null }`
- Added to `BoardEvent` union, parse/serialize, `eventsForCard`, delete-prune invariant (no remaining event cites deleted id).

### Agent tools (exactly **fourteen** ids)

Living twelve plus:

- `kanban_attach` — `{ boardSlug, cardId, name, contentBase64 }`; `POST /v1/attachments`; success content MUST include attachment id, name, absolute path, and byteLength. Failures → error content; board unchanged.
- `kanban_attachment_read` — `{ boardSlug, cardId, attachmentId }`; GET route; success content MUST include id, name, absolutePath, byteLength, and contentBase64. Missing/mismatch → error content; no write.

`kanban_show` MUST append, after existing blocks, one line per attachment in append order:

`Attachment: <name> | <absolutePath> | <byteLength> | <id>`

(Use `|` separators so names with `@` stay unambiguous; reject control chars in name so lines stay single-line.) When `attachments` absent or empty, omit the entire attachment section (no header).

Update agent-board-tools Purpose from “Ten/twelve” to fourteen locked ids including the two new ones. Every tool keeps required non-blank `boardSlug`.

### UI (panel + page parity)

Both surfaces MUST show in card detail:

- Attachment list: name + byteLength + id (id for disambiguation when names duplicate).
- Add: file picker → FileReader/arrayBuffer → base64 → `POST /v1/attachments` via `host.serviceRequest`; loading and exact error surfaces; on success re-render detail from returned board (no bytes stored in `BoardState` beyond metadata).
- Remove: confirm → `removeCardAttachment` apply; on success re-render.
- Download/open: `GET /v1/attachments/...` then browser download of decoded bytes when the guest can; if download unsupported in sandbox, still show absolutePath text for the operator.
- Board settings: empty text field for `maxAttachmentBytes` (empty = unset, same parser pattern as dispatcher caps). No numeric placeholder default.
- Update board-columns interactive-control inventory for new controls.

### Multi-board

- Every attach/read/remove/show path requires `boardSlug`.
- Attachment files live globally under `attachments/`; membership validated only against the named board’s card.
- Cross-board attach/read/remove forbidden (404 / error; other boards untouched).

### Spec / module touch list

New capability: `card-attachments`. Modify: `board-service` (routes, Bearer, APPLY_TYPES 30, GC, startup orphan pass), `board-persistence` (CardAttachment, setting, events, primitives +2), `agent-board-tools` (14 tools, show lines), `bulk-card-actions` (delete GC via shared deleteCard — clarify only), `multi-board` (boardSlug scope on attachment routes), `board-columns` (inventory), possibly `card-editing` if detail hosts controls.

### Non-goals

- Inventing / installing a numeric default for `maxAttachmentBytes`.
- Bytes in `host.storage` or board JSON.
- Relocating `board-document.json`.
- Sharing one file blob across cards in v1.
- MIME sniffing / AV scanning.
- Agent bulk-attach; rename after create.
- New manifest capabilities.
- Foreign dirty staging; push/PR/worktree.

## Open Questions

None. Unset-setting refuse, path persistence vs absolute consumer path, base64-vs-decoded size, GC success+`gcWarning`, APPLY_TYPES 30, fourteen tools, and UI parity are decided above. Numeric default remains a separate future approval (non-normative recommendation only).
