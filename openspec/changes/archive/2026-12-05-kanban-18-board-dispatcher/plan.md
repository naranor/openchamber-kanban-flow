# kanban-18-board-dispatcher Implementation Plan

> **For agentic workers:** Implement on branch `kanban-18-board-dispatcher` without a git worktree. Follow `tasks.md` TDD order. Do not invent numeric defaults or cron.

**Goal:** Keep-running service claims eligible `ready` cards (closed parents, priority then age) **only when `maxConcurrentRunning` is set**, starts sessions via `sessionControl`, enforces board-configured caps/TTL/failure park, and exposes guest settings/schedule UI.

**Architecture:** Pure domain adds fields + `setBoardDispatcherSettings` / `setCardSchedule` / `releaseStaleDispatchClaim` and pick helpers. Service owns pass orchestration (mutex for R/W only; `sessions.start` outside), tick route, and wake coalescing. Guests edit settings/schedule through existing apply client. Plugin show adds optional lines. Live reload ownership unchanged.

**Tech Stack:** TypeScript strict, Bun tests, `@openchamber/sdk` ServiceHost `sessions.start`, Biome.

---

## Phase B + 0

- [ ] **Step 1:** Branch + planning commit per `tasks.md` B.*; create `apply.md` in 0.1; baseline `bun test`.

## Task 1: Domain + store

- [ ] **Step 1:** Red tests in `tests/dispatcherDomain.test.ts` per `tasks.md` 1.1 (include BoardCommand primitives **25**).
- [ ] **Step 2:** `bun test tests/dispatcherDomain.test.ts` — expect red; log in `apply.md`.
- [ ] **Step 3:** Extend `src/domain/board.ts`, `events.ts`, `src/store/boardRepository.ts` until green; log green.

## Task 2: Service dispatcher

- [ ] **Step 1:** Red tests in `tests/serviceDispatcher.test.ts` (+ `tests/service.test.ts` APPLY_TYPES **25→27**, BoardCommand-only release) per tasks 2.1; log red.
- [ ] **Step 2:** Add `src/service/hostSessions.ts`, dispatcher module, wire types, tick route, wake hooks in `src/service/app.ts` / `main.ts`; set `sessionControl: {}` in `package.json`.
- [ ] **Step 3:** `bun run build` for `service/main.js`; green tests; log green.

## Task 3: Guest UI

- [ ] **Step 1:** Red UI tests (panel+page) per tasks 3.1; log red.
- [ ] **Step 2:** Implement `boardFilters` / `surfaceRenderer` / `boardReady` / CSS; rebuild panel; log green.

## Task 4: Plugin show

- [ ] **Step 1:** Red show-line tests; implement `src/plugin/index.ts`; rebuild plugin; log red→green.

## Task 5–7: Check, verify, merge, archive

- [ ] Follow `tasks.md` sections 5–7 exactly (purity suites → format/typecheck/lint → check → apply.md → verify.md → `bun run build` → feat commit → merge → archive → chore commit). Every red/green recorded in `apply.md`.

### Commit points

- Phase B: planning artifacts only under `openspec/changes/kanban-18-board-dispatcher/`.
- Phase C `6.4`: implementation pathspecs.
- Phase D `7.3`: synced specs + archive.
