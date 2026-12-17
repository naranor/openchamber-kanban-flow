# kanban-21-idempotent-create Implementation Plan

> **For agentic workers:** Implement on branch `kanban-21-idempotent-create` (no worktree). Follow `tasks.md` order: red tests → green → record every red→green in `apply.md`.

**Goal:** Optional per-board idempotency key on card create so agents can retry safely: first call creates; later calls with the same key return the same current card without a second create.

**Architecture:** Extend `CreateCardInput` / apply wire / `kanban_create` with optional `idempotencyKey`. Persist `BoardState.idempotencyKeys` (null-prototype map) via store whitelist. For keyed hits, return inside the apply `enqueue` **after** catalog/board resolution and **before** `options.nowIso()` / `newId()` / `wireCommand` / `createCard` / write / emit / wake — do **not** copy the decompose children-already-created branch (that path calls `nowIso()` and sets `notice`). HTTP body is `boardDocumentResponse(loaded entry)` plus top-level `cardId` for unkeyed, first keyed, and replay; `events` are the pre-replay full journal, not the domain delta `[]`. Guest form stays title-only. `deleteCard` clears map entries for the deleted id in `src/domain/deleteCard.ts`.

**Tech Stack:** TypeScript strict, Bun tests, OpenChamber host service + OpenCode plugin, Biome.

**Exact refuse strings:** see `tasks.md` header. Binding: when plan and `tasks.md` differ, **`tasks.md` wins**.

---

## Task B / 0: Branch + baseline

- [ ] **Step 1:** On `master`, confirm the dirty set is only the foreign allowlist plus this change’s planning files (no unexpected `src/`/`tests/`/`panel/`); `git checkout -b kanban-21-idempotent-create`; stage explicit pathspecs under `openspec/changes/kanban-21-idempotent-create/` (brainstorm, proposal, design, specs, tasks, plan — never `.openspec.yaml`); planning commit why these specs exist.
- [ ] **Step 2:** Confirm HEAD is `kanban-21-idempotent-create` (no worktree). Stop if unexpected dirty paths appear under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record it in `apply.md`.

## Task 1: Domain create + apply replay + delete reclaim

- [ ] **Step 1:** Red tests covering full `tasks.md` §1.1 in `tests/domain.test.ts` / `tests/boardPersistenceDomain.test.ts` (or a focused new file).
- [ ] **Step 2:** Implement `CreateCardInput`, `BoardState.idempotencyKeys`, and the `createCard` map write in `src/domain/board.ts`. Clear the map in `src/domain/deleteCard.ts` (drop every entry whose value is the deleted id; omit `idempotencyKeys` when none remain). In `src/domain/events.ts`, the `applyBoardCommand` hit returns before the mutating `createCard` call.
- [ ] **Step 3:** Domain tests green; log red→green in `apply.md`.

## Task 2: Store round-trip

- [ ] **Step 1:** Red tests covering full `tasks.md` §2.1 in store/persistence tests.
- [ ] **Step 2:** Implement parse/serialize in `src/store/boardRepository.ts`.
- [ ] **Step 3:** Store tests green; log.

## Task 3: Service replay + cardId + multi-board

- [ ] **Step 1:** Red tests covering full `tasks.md` §3.1 (including multi-board alpha/beta cases) in `tests/service.test.ts`.
- [ ] **Step 2:** For non-`createCard` commands keep living early id/nowIso reject. For `createCard`: after `openCatalog` + empty slug / missing catalog / unknown-archived 404, then guest id/nowIso reject, then key normalize, then title/column, then on hit return `{ ...boardDocumentResponse(loadedEntry), cardId }` with no `notice` and without calling `nowIso`/`newId`/`wireCommand`/`createCard`/write/emit/wake; on miss, `wireCommand` passes trimmed key when present and every success sets top-level `cardId`. Rebuild `service/main.js`.
- [ ] **Step 3:** §3.1 green; log. Then run §3.3 confirmation (tick green if already passing; implement gaps only if red).

## Task 4: Plugin kanban_create

- [ ] **Step 1:** Red tests covering full `tasks.md` §4.1 in `tests/plugin.test.ts`.
- [ ] **Step 2:** Implement `src/plugin/index.ts`; rebuild `plugin/index.js`.
- [ ] **Step 3:** Plugin tests green; log.

## Task 5–6: UI non-change + check + verify + feat commit

- [ ] **Step 1:** Expected-green tests for full `tasks.md` §5.1. Confirm no UI field was added. Rebuild `panel/*` only if needed. Then separate commands: `bun test`, `bun run format`, `bun run typecheck`, `bun run lint`, `bun run check`.
- [ ] **Step 2:** Finalize `apply.md` red→green log. Downstream notes: recommend an optional user-approved key length cap — not installed; slice 22+ unchanged. Write `verify.md` Purpose for all modified capabilities; tick checkboxes; `openspec validate kanban-21-idempotent-create`.
- [ ] **Step 3:** `bun run build`. Stage explicit pathspecs only: `src`, `tests`, `panel` (if touched), planning/`apply.md`/`verify.md` under the change dir (never `.openspec.yaml`), plus `package.json` / `service` / `plugin` / `scripts` only if changed. Commit `feat(kanban-21): idempotent create with optional key`.

## Task 7: Merge + archive

- [ ] **Step 1:** Two Shell calls: `git checkout master`, then `git merge --no-ff kanban-21-idempotent-create -m "Merge branch 'kanban-21-idempotent-create'"`.
- [ ] **Step 2:** `openspec archive kanban-21-idempotent-create --yes`; replace TBD Purpose in the synced specs with the Purpose from `verify.md`; confirm living specs show optional key, `cardId`, and replay no-write.
- [ ] **Step 3:** Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never `.openspec.yaml`). Commit `chore(kanban-21): sync specs and archive change`. `bun run check` on `master`.
