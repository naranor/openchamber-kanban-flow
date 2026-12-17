# Verify — kanban-20-card-attachments

**Change**: `kanban-20-card-attachments`  
**Verified at**: `2026-12-05 14:30`  
**Iteration**: `1`  
**Verifier**: supervised SFF agent

## Purpose

Deliver card file attachments with metadata-only catalog storage, bytes under `$OPENCHAMBER_SERVICE_DATA_DIR/attachments/<id>` beside root `board-document.json`, board setting `maxAttachmentBytes` (no numeric default), dual-surface detail UI (add/remove/download), delete/startup GC, and agent tools `kanban_attach` / `kanban_attachment_read`.

### Spec purposes (new / changed)

- **card-attachments**: Metadata `{id,name,relativePath,byteLength}`; FS beside SoT; POST/GET routes; exact refuse strings; GC + `gcWarning`; dual-surface UI.
- **board-service**: APPLY_TYPES 30; attachment routes + Bearer; enqueue mutex; root SoT unchanged.
- **board-persistence**: attachments + `maxAttachmentBytes` serde; events; BoardCommand primitives **29** (incl. domain-only `addCardAttachment`).
- **agent-board-tools**: Fourteen tools; attach/read schemas; show Attachment lines; APPLY docs 30.
- **bulk-card-actions**: Sequential delete GC; `gcWarning` not a failure.
- **multi-board**: boardSlug-scoped attach/read/remove; cross-board 404; shared-id GC keep.
- **board-dispatcher**: New apply types do not wake; settings field for max bytes.
- **board-columns** / **card-editing**: Inventory + `section.card-attachments` view-only.
- **board-filters**: Search ignores attachment name (explicit non-change).
- **live-board**: Attachment events reload via board-changed; no unread/session/live-status bump.

## Checklist

- [x] Domain metadata/setting/remove/events + store serde covered by tests
- [x] Service POST/GET + APPLY 30 + FS GC/orphan
- [x] Dual-surface UI section + settings + download
- [x] Plugin fourteen tools + show Attachment lines
- [x] `bun test` green (663)
- [x] `bun run check` green
- [x] `openspec validate kanban-20-card-attachments`

---

## 1. Structural Validation (`openspec validate`)

- [x] Change validates (`openspec validate kanban-20-card-attachments`)

**Result**: valid (warnings only: long requirement text in several delta specs)

---

## 2. Task Completion (`tasks.md`)

- [x] All Phase B–C tasks ticked before feat commit; Phase D ticked after archive

**Incomplete tasks**: none blocking archive

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| card-attachments | ✗ pending sync | new capability |
| board-service | ✗ pending sync | APPLY 30 + routes |
| board-persistence | ✗ pending sync | primitives 29 |
| agent-board-tools | ✗ pending sync | fourteen tools |
| bulk-card-actions | ✗ pending sync | GC on delete |
| multi-board | ✗ pending sync | boardSlug scope |
| board-dispatcher | ✗ pending sync | no-wake + settings |
| board-columns | ✗ pending sync | inventory |
| card-editing | ✗ pending sync | section |
| board-filters | ✗ pending sync | non-change |
| live-board | ✗ pending sync | non-change |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design | specs | Gap |
|---|---|---|---|
| Bytes beside SoT | attachments/\<id\> | card-attachments | none |
| APPLY 30 | set/remove wires | board-service | none |
| Primitives | early “28” | board-persistence **29** | resolved: domain-only add |
| No max default | recommend only | maxAttachmentBytes unset refuses | none |

**Drift warnings**: Early proposal/design still say primitives 28 in places; implementation + board-persistence delta lock **29**. Archive sync uses delta specs.

---

## 5. Implementation Signal

- [x] Feat commit stages only this change’s pathspecs (foreign dirty left unstaged)
- [ ] Push — intentionally skipped (SFF rule)

**Commit range**: planning `afd3515` → feat (this iteration)

---

## Overall Decision

- [x] ✅ PASS — proceed to merge / archive / chore sync

**Next step**: Phase D merge `--no-ff`, `openspec archive --yes`, fix TBD Purpose from this file, chore commit, `bun run check` on master.
