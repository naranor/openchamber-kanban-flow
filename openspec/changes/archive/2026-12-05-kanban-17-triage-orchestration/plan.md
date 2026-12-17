# kanban-17-triage-orchestration Implementation Plan

> **For agentic workers:** Follow `tasks.md` checkboxes as acceptance; this plan is the TDD outline. No worktree. No intermediate commits until `7.4`.

**Goal:** Guest triage «Уточнить»/«Разложить» via `host.generate`, atomic composite service apply, auto-decompose switch, and agent clarify/decompose tools with capability `model`.

**Architecture:** Guest owns LLM (`src/host/generate.ts`). Service expands wire composites to primitive `BoardCommand[]`, runs `applyBoardCommandChain`, one write (or idempotent no-op). Plugin posts structured composites only.

**Tech Stack:** TypeScript strict, Bun test, `@openchamber/sdk` 2.8.2, Biome.

**Refs:** `design.md`, `specs/**`, `tasks.md` (full acceptance). One Shell = one command; `required_permissions: ["all"]`; `block_until_ms >= 90000`. Locked eligibility message: `Card is not in triage: <id>` (triage-orchestration spec).

---

## Phase B — Planning branch

- [ ] **B.1:** Confirm foreign-only dirties; `bun test` green.
- [ ] **B.2:** `git checkout -b kanban-17-triage-orchestration`.
- [ ] **B.3:** Stage explicit paths under `openspec/changes/kanban-17-triage-orchestration/` (never `.openspec.yaml`); planning commit why specs exist.

## Task 0 — Apply stub

- [ ] **0.1:** Write `apply.md` stub (branch, no worktree); baseline `bun test`; record in apply.md.

## Task 1 — Domain chain + fields

- [ ] **1.1a:** `tests/triageDomain.test.ts` — empty chain; contiguous `seq`; marker emits `[]`; triage events board-unchanged; `eventsForCard` includes triage card events, excludes `board.auto_decompose_set`; 22 primitives.
- [ ] **1.1b:** Store round-trip marker/`autoDecompose`; reject `false` / empty marker.
- [ ] **1.2:** Implement `src/domain/{events,board,eventSeq}.ts` + store serializers; green.

## Task 2 — Service composites

- [ ] **2.1a:** Extend `tests/service.test.ts` — APPLY_TYPES 25; specify/decompose; priorityText; blank title; `Card not found`; `Card is not in triage: <id>`; marker no-op notice; GET show `triageDecomposedChildIds`.
- [ ] **2.1b:** Mid-chain abort; parentChildIndex / XOR / cycle / orphan; setBoardAutoDecompose.
- [ ] **2.2:** Expand in `src/service/app.ts`; rebuild `service/main.js`; green.

## Task 3 — Generate + manifest

- [ ] **3.0:** Extend `tests/support/host.ts` with `generate` queue / `NO_MODEL` / `MODEL_FAILED`.
- [ ] **3.1:** Red generate adapter + `manifest.test.ts` / source suites for capabilities `['sessions','prompt','model']`; omit `maxOutputTokens`; `host.generate` only in `generate.ts`.
- [ ] **3.2:** Add `src/host/generate.ts`; update `package.json`; green.

## Task 4 — Guest UI + auto-decompose

- [ ] **4.1a:** Panel+page triage section; busy/`holdsDrafts` (Escape does not clear); generate prompt JSON; parse/tempId/projects/host errors.
- [ ] **4.1b:** Auto-decompose seed/create-only/slug/switch/reopen/tail; filters «Авторазложение»; board-changed searchDraft; `cardEvents` timeline; notice path.
- [ ] **4.2:** Wire `boardReady.ts`, `surfaceRenderer.ts`, `boardFilters.ts`, `cardEvents.ts`, `panel/style.css`; rebuild panel; green.

## Task 5 — Plugin

- [ ] **5.1:** Twelve tools; clarify/decompose XOR; boardSlug; `kanban_show` marker line; no generate in plugin.
- [ ] **5.2:** Implement `src/plugin/index.ts`; rebuild `plugin/index.js`; green.

## Task 6–8 — Check, verify, merge, archive

- [ ] **6.1–6.2:** Named purity suites (incl. `.board-filters-auto-decompose`) + format/typecheck/lint/test.
- [ ] **7.1–7.4:** Rebuild bundles then `bun run check`; finalize `apply.md`/`verify.md` (all modified deltas); validate; stage explicit pathspecs; `feat(kanban-17): triage specify decompose and agent tools`.
- [ ] **8.1–8.3:** Merge `--no-ff`; archive `--yes`; replace TBD Purpose from verify; grep no TBD; chore commit; check green.

## Commit points

1. Phase B planning commit (specs only).
2. Phase C `7.4` feat commit.
3. Phase D `8.3` chore archive commit.

No other commits. No push/PR.
