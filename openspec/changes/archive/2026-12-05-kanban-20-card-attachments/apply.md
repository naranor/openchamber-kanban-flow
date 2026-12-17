# Apply — kanban-20-card-attachments

## Execution Context

- **Branch:** `kanban-20-card-attachments` (no git worktree)
- **Planning commit:** `afd3515` docs(kanban-20)
- **Iteration:** 1
- **Worktree:** none

## Red → Green Log

| Task | Suite | Red | Green |
|------|-------|-----|-------|
| 0.1 baseline | `bun test` | — | living suite on branch start |
| 1.1–1.2 domain/store | `tests/attachmentsDomain.test.ts` | missing API / serde | green (primitives 29, events, prune) |
| 2.1–2.2 service FS | `tests/attachmentsService.test.ts` + `tests/service.test.ts` | no routes / APPLY 28 | green (APPLY 30, POST/GET, GC) |
| 3.1–3.2 UI | `tests/assigneePanel.test.ts`, `commentPanel`, `cardDetail` | layout without `card-attachments` | green (section + settings + download) |
| 4.1–4.2 plugin | `tests/plugin.test.ts` | twelve/thirteen tools | green (fourteen ids) |
| 5.2 / 6.1 full | `bun run check` | — | green (663 tests) |

## Downstream

- Recommend optional user-approved default for `maxAttachmentBytes` (e.g. 5242880) — **not installed**.
- Slices 21+ unchanged; keep root SoT + sole-writer service.
- Delete GC already cleans attachment refs across the catalog.

## Deviations

- `BoardCommand` primitives are **29** (includes domain/service-internal `addCardAttachment`); guest `APPLY_TYPES` stay **30** (`setMaxAttachmentBytes`, `removeCardAttachment` only as new wires). Early proposal/design wording said 28; delta `board-persistence` + tests lock 29.
- Attachment remove uses `window.confirm`; download uses Blob + anchor click after GET length check.
