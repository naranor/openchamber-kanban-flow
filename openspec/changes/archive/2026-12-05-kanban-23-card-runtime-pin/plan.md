# kanban-23-card-runtime-pin Implementation Plan

> **For agentic workers:** Follow `tasks.md` checkboxes; this plan decomposes each group into TDD micro-steps. No intermediate commits; Phase C commit is tasks `7.4`.

**Goal:** Per-card skills list and model (optional provider) applied on the next manual or dispatcher start, without retargeting a live session or inventing defaults when unset.

**Architecture:** Store pin on `TaskCard`; edit via `updateCard`; shared `buildSessionStartPromptWithPin`; service `sessions.start` gets optional `model`; pinned manual Start uses `POST /v1/session/start`; unpinned keeps guest worktree. Skills go in the prompt header (SDK 2.8.2 has no skills start field).

**Tech Stack:** TypeScript strict, Bun tests, `@openchamber/sdk` 2.8.2, Biome, OpenChamber panel/page IIFE + service/plugin ESM.

**Specs / design:** `openspec/changes/kanban-23-card-runtime-pin/{design,proposal,brainstorm}.md` and `specs/**`.

---

## Task B: Phase B (from tasks.md)

- [ ] **Step 1:** Confirm dirty allowlist + planning files only (`tasks.md` B.1).
- [ ] **Step 2:** `git checkout -b kanban-23-card-runtime-pin` (B.2).
- [ ] **Step 3:** Stage explicit planning pathspecs (never `.openspec.yaml`); planning commit (B.3).

## Task 0: Pre-flight

- [ ] **Step 1:** Confirm branch `kanban-23-card-runtime-pin`, no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] **Step 2:** Write `apply.md` stub (branch, no worktree, empty red→green table).
- [ ] **Step 3:** `bun test` baseline green; log in `apply.md`.

## Task 1: Domain pin + WithPin

- [ ] **Step 1:** Add `tests/runtimePinDomain.test.ts` covering tasks `1.1` cases (update/create/preserve/WithPin/errors).
- [ ] **Step 2:** Run `bun test tests/runtimePinDomain.test.ts` — expect red; log.
- [ ] **Step 3:** Extend `TaskCard`, `UpdateCardInput`, `createCard`, `updateCard` strip helpers, `events.ts` `CardUpdatedField`/`changedCardFields`, export `buildSessionStartPromptWithPin` from `src/domain/board.ts` + barrel.
- [ ] **Step 4:** Re-run until green.

## Task 2: Store

- [ ] **Step 1:** Add/extend persistence tests for canonical keys and malformed pin (`2.1`).
- [ ] **Step 2:** Red run; implement `boardRepository.ts` parse/serialize; green.

## Task 3: Service + dispatcher + route

- [ ] **Step 1:** Tests for `hostSessions` model, `PreparedClaim` freeze, dispatcher mapping/bounds, `POST /v1/session/start`, apply/show/create-wire (`3.1`).
- [ ] **Step 2:** Red; implement `hostSessions.ts`, `dispatcher.ts`, `app.ts`; `bun run build` service; green.

## Task 4: Plugin

- [ ] **Step 1:** Plugin create/show pin tests (`4.1`); red.
- [ ] **Step 2:** Implement `src/plugin/index.ts`; rebuild `plugin/index.js`; green.

## Task 5: UI + boardReady dual path

- [ ] **Step 1:** Panel/page detail + Start path tests (`5.1`); red.
- [ ] **Step 2:** Implement `surfaceRenderer.ts` fields, `boardReady.ts` pinned/unpinned Phase 2; rebuild panel bundles; green.

## Task 6: Cross-cutting

- [ ] **Step 1:** Triage/bulk/live/oversize/multi-board/journal tests (`6.1`); red or confirm green.
- [ ] **Step 2:** Separate Shell calls: `bun test`, `bun run format`, `bun run typecheck`, `bun run lint`.

## Task 7: Verify + feat commit

- [ ] **Step 1:** `bun run check`.
- [ ] **Step 2:** Finalize `apply.md`; write `verify.md` (Purpose + manual unknown-skill note).
- [ ] **Step 3:** `openspec validate kanban-23-card-runtime-pin`.
- [ ] **Step 4:** `bun run build`; stage explicit pathspecs; commit `feat(kanban-23): card skills and model runtime pin`.

## Task 8: Phase D

- [ ] **Step 1:** `git checkout master` (one Shell call).
- [ ] **Step 2:** `git merge --no-ff kanban-23-card-runtime-pin -m "Merge branch 'kanban-23-card-runtime-pin'"` (separate Shell call).
- [ ] **Step 3:** `openspec archive kanban-23-card-runtime-pin --yes`; fix TBD Purpose.
- [ ] **Step 4:** Stage `openspec/specs` + `openspec/changes` only; `chore(kanban-23): sync specs and archive change`; `bun run check`.

## Commit points

- Planning: tasks `B.3` only (openspec change files).
- Feat: tasks `7.4`.
- Chore: tasks `8.3`.
- No other commits; no push/PR/worktree.
