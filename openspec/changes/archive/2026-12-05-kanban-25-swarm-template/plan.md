# kanban-25-swarm-template Implementation Plan

> **For agentic workers:** Follow `tasks.md` checkboxes. When plan and `tasks.md` differ, **`tasks.md` wins**. Shell/permissions/dirty allowlist: only `tasks.md`. Commits only at Phase B, `6.4`, and `7.3` (SFF). No worktree, no push/PR. Log every red run in `apply.md`. Tick test-authoring tasks once red is observed.

**Goal:** One board action creates an atomic four-level swarm DAG (done root, ready workers, todo verifier, todo assembler) with project-gated assignees and zero half-created cards.

**Architecture:** Wire-only composite `applySwarmTemplate` expands in `src/service/swarmWire.ts` to primitives via create-time `parentIds`, root `updateCard` for the shared note, assignees, then journal-only `recordSwarmTemplateApplied`. Guest form resolves project names through `ProjectsState` + `resolveProjectName`, then one `applyAndSave`. Domain/store own the event + deleteCard prune. Dispatcher wakes `claim+stale` when new ready workers appear.

**Tech Stack:** TypeScript strict, Bun tests, sole-writer OpenChamber service, shared panel/page UI.

**Specs:** `openspec/changes/kanban-25-swarm-template/specs/**`. **Design:** `design.md` (expand order, prune algorithm, wake).

---

## B / 0 — Branch + apply stub

- [ ] **B.1** On `master`, confirm dirty set is only the foreign allowlist in `tasks.md` plus this change’s planning files; no unexpected `src/`/`tests/`/`panel/`. Prefer `bun run check` green on master before branching.
- [ ] **B.2** `git checkout -b kanban-25-swarm-template`.
- [ ] **B.3** Stage explicit planning pathspecs (never `.openspec.yaml`; never whole-dir add); commit why specs exist.
- [ ] **0.1** Confirm HEAD is `kanban-25-swarm-template` (no worktree). Stop if unexpected dirty under `src/`/`tests/`/`panel/`. Create `apply.md` (branch, no worktree, red→green log). Baseline `bun test` green.

## 1 — Domain

- [ ] **1.1** Red `tests/swarmTemplateDomain.test.ts` + extend `tests/deleteCardDomain.test.ts` per every bullet in `tasks.md` 1.1. Log red in `apply.md`.
- [ ] **1.2** Implement `src/domain/events.ts`, `src/domain/deleteCard.ts`, barrel → green.

## 2 — Store

- [ ] **2.1** Red `tests/swarmTemplateStore.test.ts` per `tasks.md` 2.1 (round-trip; empty `workerIds` / missing verifier → invalid-board). Log red in `apply.md`.
- [ ] **2.2** Implement `src/store/boardRepository.ts` → green.

## 3 — Service

- [ ] **3.1** Red `tests/swarmTemplateService.test.ts` covering every bullet in `tasks.md` 3.1. Log red in `apply.md`.
- [ ] **3.2** Implement `src/service/swarmWire.ts`; `app.ts` APPLY_TYPES + composite `if` only (**MUST NOT** `wireCommand` case); `dispatcher.ts` explicit `applySwarmTemplate` wake branch + matrix comment listing it; rebuild `service/main.js` → green.

## 4 — Guest UI

- [ ] **4.1** Red `tests/swarmTemplateGuest.test.ts` covering every bullet in `tasks.md` 4.1. Log red in `apply.md`.
- [ ] **4.2** Implement `boardReady`, `surfaceRenderer`, `cardEvents`, `panel/style.css`; rebuild `panel/main.js` and `panel/page.js` → green.

## 5 — Cross-cut

- [ ] **5.1** As `tasks.md` 5.1 (confirmation-only allowed when living tests already cover). Log red only if new failing tests written.
- [ ] **5.2** Separate shells: `bun test` → `bun run format` → `bun run typecheck` → `bun run lint`.

## 6 — Verify + feat commit

- [ ] **6.1** `bun run check`.
- [ ] **6.2** Finalize `apply.md` + downstream notes (26 PR / 27 hotspot; recommend max-N, not installed).
- [ ] **6.3** Write full `verify.md` (Purpose for all twelve delta specs + task checkboxes); run openspec-verify-change / `openspec validate kanban-25-swarm-template` (and `--all` if skill requires).
- [ ] **6.4** `bun run build`; stage explicit pathspecs under `src` `tests` `panel` + change apply/verify/planning (**never** `.openspec.yaml`) plus `package.json`/`service`/`plugin`/`scripts` only if changed; commit `feat(kanban-25): atomic swarm template DAG apply`.

## 7 — Merge + archive

- [ ] **7.1a** `git checkout master`.
- [ ] **7.1b** `git merge --no-ff kanban-25-swarm-template -m "Merge branch 'kanban-25-swarm-template'"`.
- [ ] **7.2** Sync delta specs into `openspec/specs` (archive/`openspec-sync-specs` as skill requires); `openspec archive kanban-25-swarm-template --yes`; fix TBD Purpose from `verify.md`.
- [ ] **7.3** Stage `openspec/specs` + `openspec/changes` for this archive only; commit `chore(kanban-25): sync specs and archive change`; `bun run check` green.
