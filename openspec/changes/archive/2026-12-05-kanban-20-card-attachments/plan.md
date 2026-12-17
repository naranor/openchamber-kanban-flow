# kanban-20-card-attachments Implementation Plan

> **For agentic workers:** Implement on branch `kanban-20-card-attachments` (no worktree). Follow `tasks.md` order: red tests → green → record every red→green in `apply.md`.

**Goal:** Card file attachments with bytes under the service data dir beside root `board-document.json`, metadata on cards, board `maxAttachmentBytes`, guest UI, agent attach/read tools, and GC on remove/delete.

**Architecture:** Service owns FS under `attachments/<id>`; catalog JSON stores `{ id, name, relativePath, byteLength }` only; `POST/GET /v1/attachments` + apply types `setMaxAttachmentBytes`/`removeCardAttachment`; absolute paths computed with containment; serialized enqueue GC + startup orphan pass; plugin tools call the same HTTP surface.

**Tech Stack:** TypeScript strict, Bun tests, OpenChamber host service + panel/page IIFE + OpenCode plugin, Biome.

**Exact refuse strings:** see `tasks.md` header. Binding: when plan and `tasks.md` differ, **`tasks.md` wins**.

---

## Task B / 0: Branch + baseline

- [ ] **Step 1:** Confirm foreign dirty allowlist only; `git checkout -b kanban-20-card-attachments`; stage explicit planning files under `openspec/changes/kanban-20-card-attachments/` (never `.openspec.yaml`); planning commit.
- [ ] **Step 2:** Create `apply.md` stub; run `bun test`; record baseline.

## Task 1: Domain + store

- [ ] **Step 1:** Red tests covering full `tasks.md` §1.1: CardAttachment serialize (omit empty; reject `[]`/unknown keys; `relativePath===attachments/<id>`; id alphabet); maxAttachmentBytes set/clear/reject; remove + exact not-found; events round-trip/strip unknowns/no event UUID id; CardEvent excludes board setting event; timeline labels; primitives 28; deleteCard prune; no content bytes in JSON.
- [ ] **Step 2:** Implement types/commands/events in `src/domain/**` + parse/serialize in `src/store/boardRepository.ts`.
- [ ] **Step 3:** Domain/store tests green; log red→green in `apply.md`.

## Task 2: Service FS + routes + GC

- [ ] **Step 1:** Red tests covering full `tasks.md` §2.1: APPLY 30; Bearer 401; blank/missing boardSlug 400; 404 classes; extra keys/nowIso/id reject on POST and both apply types; exact limit/name/base64 strings; empty→0 bytes; writeDocument fail → unlink rollback; show absolutePath; GC last-ref / other-board keep / missing silent / mismatch gcWarning / containment; startup orphan (regular only; skip symlink/dir; no mkdir if missing; unreadable → warning + listen); board-changed; wake neither; bulk gcWarning not failure + partial GC kept.
- [ ] **Step 2:** Implement routes/GC in `src/service/app.ts` (+ FS helper module if needed); rebuild `service/main.js`.
- [ ] **Step 3:** Service tests green; log.

## Task 3: UI panel + page

- [ ] **Step 1:** Red tests covering full `tasks.md` §3.1: view-only section (hidden in edit); Add/Remove/download with boardSlug; exact errors including download length mismatch; holdsDrafts/attachmentBusy; no contentBase64 in BoardState/detail; settings empty→null; dual-surface; search ignores attachment name; board-changed reloads metadata without session/live-status mutation; attachment-only events no badge bump; inventory/CSS.
- [ ] **Step 2:** Implement `src/ui/**`, `boardReady.ts`, CSS; rebuild `panel/*.js`.
- [ ] **Step 3:** UI tests green; log.

## Task 4: Plugin tools

- [ ] **Step 1:** Red tests covering full `tasks.md` §4.1: fourteen ids; no package imports; schemas; success fields (id/name/absolutePath/byteLength; read + contentBase64); blank boardSlug; discovery/listen/Bearer failures unchanged board; cross-board/card 404 content; show Attachment lines; APPLY docs 30.
- [ ] **Step 2:** Implement `src/plugin/index.ts`; rebuild `plugin/index.js`.
- [ ] **Step 3:** Plugin tests green; log.

## Task 5–6: Check + verify + feat commit

- [ ] **Step 1:** `bun test`; `bun run format`; `bun run typecheck`; `bun run lint`; then `bun run check`.
- [ ] **Step 2:** Finalize `apply.md` + write `verify.md`; `openspec validate kanban-20-card-attachments`.
- [ ] **Step 3:** `bun run build`; stage explicit pathspecs (never `.openspec.yaml` / foreign); `feat(kanban-20): card attachments via service data dir`.

## Task 7: Merge + archive

- [ ] **Step 1:** `git checkout master`; `git merge --no-ff kanban-20-card-attachments`.
- [ ] **Step 2:** `openspec archive kanban-20-card-attachments --yes`; fix TBD Purpose; confirm living specs show APPLY 30 / primitives 28 / fourteen tools.
- [ ] **Step 3:** Stage `openspec/specs` + `openspec/changes` only; `chore(kanban-20): sync specs and archive change`; `bun run check`.
