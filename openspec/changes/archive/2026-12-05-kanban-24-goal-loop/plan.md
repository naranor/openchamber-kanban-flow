# kanban-24-goal-loop Implementation Plan

> **For agentic workers:** Follow `tasks.md` checkboxes. This plan expands each numbered task into TDD micro-steps. Commits only at Phase B, `7.4`, and `8.3` (SFF). No worktree, no push/PR.

**Goal:** Add per-card goal loop: open-board guest judge via `generateText`, continue via service `sessions.send`, match gate for done/review, pending/continue-failed retry.

**Architecture:** Domain (`src/domain/goalLoop.ts` + board/events) owns goal fields, gates, and pure judge state transitions (no `sessions.send`). Service owns `lastReply`/`send`, APPLY_TYPES (30→34), mutex + optimistic hash continue, enable-on-running stamp, wake carve-outs. Guest (`src/ui/goalLoop.ts`) owns turn detection, pending-before-generate, UI. Plugin: show/create + gate error surfaces; never call a model.

**Tech Stack:** TypeScript strict, Bun tests, `@openchamber/sdk` 2.8.2 (`sessionControl.content`, `sessions.lastReply`/`send`), sole-writer service.

**Specs:** `openspec/changes/kanban-24-goal-loop/specs/**`. **Design:** `design.md` (templates, budget, wake matrix).

---

## B / 0 — Branch + apply stub

- [ ] **B.1** Confirm dirty allowlist; no unexpected `src/`/`tests/`/`panel/`.
- [ ] **B.2** `git checkout -b kanban-24-goal-loop`.
- [ ] **B.3** Stage explicit planning pathspecs (never `.openspec.yaml`); commit why specs exist.
- [ ] **0.1** Create `apply.md` (branch, no worktree, red→green log). Baseline `bun test` green.

## 1 — Domain

- [ ] **1.1** Red `tests/goalLoopDomain.test.ts` covering every bullet in `tasks.md` 1.1 (pure state only — no send): fields; update/create validates; clear all goal_*; match gate + match→complete + match→requestReview; record/clear pending; apply preconditions; duplicate hash; `Use retryGoalContinue`; budget limit=1/3; absent limit unlimited continue; unreachable/limit-block `needs_input`; leave-running/`startCardSession` reset; preserve tenant/pin/goal on move/link/assignee/block; CardUpdatedField; domain purity. Log red in `apply.md`.
- [ ] **1.2** Implement `src/domain/goalLoop.ts`, `board.ts`, `events.ts`, barrel → green.

## 2 — Store

- [ ] **2.1** Red `tests/goalLoopStore.test.ts`: serialize after pin; malformed; event payloads.
- [ ] **2.2** Implement `src/store/boardRepository.ts` → green.

## 3 — Service

- [ ] **3.1** Extend service-host doubles for `lastReply`/`send`. Red `tests/goalLoopService.test.ts` covering every bullet in `tasks.md` 3.1 (mutex before optimistic hash/send; dual-surface; continue-failure internal not APPLY_TYPES; wake matrix; enable stamp empty/fail; create-wire + replay; no service-written pending; manifest content).
- [ ] **3.2** Implement `src/service/app.ts`, `hostSessions.ts`, `dispatcher.ts`, `sha256.ts`, `package.json` `sessionControl.content`; rebuild `service/main.js` → green.

## 4 — Plugin

- [ ] **4.1** Red `tests/goalLoopPlugin.test.ts`: show/create/gates; no model.
- [ ] **4.2** Implement `src/plugin/index.ts`; rebuild `plugin/index.js` → green.

## 5 — Guest UI

- [ ] **5.1** Red `tests/goalLoopGuest.test.ts`: every bullet in `tasks.md` 5.1 including create form title-only, catch-up priority continue-failed→retry else pending→generate, locked templates from `src/domain/goalLoop.ts`, HostRequestError/empty-while-pending, clear when not (running AND session).
- [ ] **5.2** Implement `src/ui/goalLoop.ts`, `surfaceRenderer.ts`, `boardReady.ts`, `cardEvents.ts`; rebuild panel bundles → green.

## 6 — Cross-cut

- [ ] **6.1** As `tasks.md` 6.1 (columns unchanged; Cap↓/stale in dispatcher suite; living message strings).
- [ ] **6.2** Separate shells: `bun test` → `bun run format` → `bun run typecheck` → `bun run lint`.

## 7 — Verify + feat commit

- [ ] **7.1** `bun run check`.
- [ ] **7.2** Finalize `apply.md` + downstream notes.
- [ ] **7.3** Write `verify.md` Purpose; `openspec validate kanban-24-goal-loop`.
- [ ] **7.4** `bun run build`; stage explicit pathspecs under `src` `tests` `panel` + change apply/verify/planning (**never** `.openspec.yaml`) plus `package.json`/`service`/`plugin`/`scripts` if changed; commit `feat(kanban-24): card goal loop with open-board judge`.

## 8 — Merge + archive

- [ ] **8.1a** `git checkout master`.
- [ ] **8.1b** `git merge --no-ff kanban-24-goal-loop -m "Merge branch 'kanban-24-goal-loop'"`.
- [ ] **8.2** `openspec archive kanban-24-goal-loop --yes`; fix TBD Purpose from verify.md.
- [ ] **8.3** Stage `openspec/specs` + `openspec/changes` for this archive; commit `chore(kanban-24): sync specs and archive change`; `bun run check`.
