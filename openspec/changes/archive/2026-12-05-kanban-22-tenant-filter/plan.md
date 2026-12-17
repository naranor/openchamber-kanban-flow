# kanban-22-tenant-filter Implementation Plan

> **For agentic workers:** Implement task-by-task on branch `kanban-22-tenant-filter` (no worktree). Follow `tasks.md` gates. Record red→green in `apply.md`.

**Goal:** Optional card tenant label, create-time inheritance from ordered parents, and a board tenant filter (including «Без тенанта») on both surfaces via the host service.

**Architecture:** Extend pure domain `TaskCard`/`BoardFilters`/`createCard`/`updateCard`/`matchesBoardFilters`; store round-trip; service wire + show JSON; plugin create/show; filter select maps `NO_TENANT_FILTER_OPTION_ID` ↔ domain `''`; detail clear sends `tenant: null` or `''` (Clear tenant button uses `{ tenant: null }` only).

**Tech Stack:** TypeScript strict, Bun tests, Biome, OpenChamber SDK UI (`mountSelect`), host service apply mutex.

**References:** `design.md`, `specs/**/*.md`, `tasks.md`. Exact error strings listed in `tasks.md`.

---

## Task B: Phase B branch + planning commit

- [ ] **Step 1:** On `master`, confirm dirty set is only the foreign allowlist plus this change’s planning files (no unexpected `src/`/`tests/`/`panel/`).
- [ ] **Step 2:** `git checkout -b kanban-22-tenant-filter`.
- [ ] **Step 3:** Stage explicit pathspecs under `openspec/changes/kanban-22-tenant-filter/` (never `.openspec.yaml`); commit why these specs exist.

## Task 0: Pre-flight

- [ ] **Step 1:** Confirm branch `kanban-22-tenant-filter`; no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] **Step 2:** Write `apply.md` stub (branch, no worktree, empty red→green log).
- [ ] **Step 3:** Run `bun test`; record baseline exit 0 in `apply.md`.

## Task 1: Domain

- [ ] **Step 1:** Add red tests in `tests/boardFiltersDomain.test.ts` (or new `tests/tenantDomain.test.ts`) for filter tenant + match + sentinel; whitespace filter `'   '` → empty visible columns.
- [ ] **Step 2:** Add red tests for create inheritance (including non-empty override), parentIds validation, demotion → one `card.created` with `columnId: todo` and no `card.moved`/`card.linked`, update tenant (including unchanged `'acme'`), `changedFields` order `title`/`description`/`priority`/`tenant`, link preserve.
- [ ] **Step 3:** Run targeted `bun test`; record red.
- [ ] **Step 4:** Export `NO_TENANT_FILTER_OPTION_ID` from `src/domain/board.ts` and re-export from `src/domain/index.ts`.
- [ ] **Step 5:** Extend `BoardFilters` / `setBoardFilters` / `matchesTenantFilter`.
- [ ] **Step 6:** Extend `CreateCardInput` / `createCard` (parentIds + tenant resolve + demotion).
- [ ] **Step 7:** Extend `UpdateCardInput` / `updateCard`; `CardUpdatedField` + `changedCardFields`; `events.ts` `card.created.columnId` from persisted card.
- [ ] **Step 8:** Re-run domain tests green; tick 1.1/1.2.

## Task 2: Store

- [ ] **Step 1:** Red tests in `tests/boardFiltersStore.test.ts` / task parse tests for tenant key order and rejects.
- [ ] **Step 2:** Extend `FILTER_KEYS`, `parseBoardFilters`, `serializeBoardFilters`, `parseTaskCard`, serialize task whitelist.
- [ ] **Step 3:** Green; tick 2.1/2.2.

## Task 3: Service

- [ ] **Step 1:** Red service tests: (a) replay ignores tenant/parentIds and never wakes even if stored card is `ready`; (b) demoted ready→todo create does not wake; (c) ready with only closed parents wakes; plus wire validation, show JSON, tenant-only filter appends zero events.
- [ ] **Step 2:** Validate tenant/parentIds types in apply; show includes tenant; ensure wake uses persisted ready.
- [ ] **Step 3:** Rebuild `service/main.js`; green; tick 3.1/3.2.

## Task 4: Plugin

- [ ] **Step 1:** Red plugin tests for create tenant/parentIds and show omit/include.
- [ ] **Step 2:** Extend `kanban_create` / `kanban_show`; rebuild `plugin/index.js`; green; tick 4.1/4.2.

## Task 5: UI

- [ ] **Step 1:** Red UI tests for filter select mapping, empty board fourth control, create form omit, detail clear, board switch.
- [ ] **Step 2:** Implement `boardFilters.ts` tenant control; wire busy/errors in `surfaceRenderer.ts`; detail tenant field + `boardReady` update wire.
- [ ] **Step 3:** Rebuild `panel/main.js` + `panel/page.js`; green; tick 5.1/5.2.

## Task 6: Cross-cutting

- [ ] **Step 1:** Cover decompose non-inherit; foreign reload with `filters.tenant === ''` → select `NO_TENANT_FILTER_OPTION_ID`, no `filterGeneration` bump, `searchDraft` kept; empty board keeps seven `visibleColumns`; bulk respects tenant; search does not match tenant text.
- [ ] **Step 2:** Four separate Shell calls: `bun test`; `bun run format`; `bun run typecheck`; `bun run lint`; tick 6.1/6.2.

## Task 7: Verify + feat commit

- [ ] **Step 1:** `bun run check` green.
- [ ] **Step 2:** Finalize `apply.md` + write `verify.md`; `openspec validate kanban-22-tenant-filter`.
- [ ] **Step 3:** `bun run build`; stage explicit pathspecs; commit `feat(kanban-22): optional tenant label and board filter`.

## Task 8: Phase D

- [ ] **Step 1:** Shell 1: `git checkout master`. Shell 2: `git merge --no-ff kanban-22-tenant-filter -m "Merge branch 'kanban-22-tenant-filter'"`.
- [ ] **Step 2:** `openspec archive kanban-22-tenant-filter --yes`; fix TBD Purpose.
- [ ] **Step 3:** Stage explicit paths under `openspec/specs` and `openspec/changes` only (never foreign; never new `.openspec.yaml`); commit `chore(kanban-22): sync specs and archive change`; `bun run check` green.

## Commit points

- Phase B: planning artifacts only.
- After Task 7: feat implementation.
- After Task 8: chore archive sync.
- No intermediate commits; no push/PR/worktree.
