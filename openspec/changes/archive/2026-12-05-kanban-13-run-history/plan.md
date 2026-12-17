# kanban-13-run-history Implementation Plan

> **For agentic workers:** Implement on branch `kanban-13-run-history` (no worktree). Follow `tasks.md` TDD order. Do not push or open a PR.

**Goal:** Add per-card run attempt history and structured completion handoff so starts, completes, blocks, and leave-from-running leave durable rows, and children see parent last-completed run context at start.

**Architecture:** Pure domain owns `runAttempts` open/close + `completeCard` handoff algorithm. Store codecs persist attempts and `card.run_*` events. Host service remains sole writer (`APPLY_TYPES` stays 16; complete wire gains optional `handoff`). Plugin keeps eight tools with extended `kanban_complete`/show. Guest Done uses `card-complete-prompt` → apply `completeCard`; detail shows `section.card-runs`.

**Tech Stack:** TypeScript strict, Bun tests, Biome, OpenChamber service/plugin IIFE/ESM bundles.

**References:** `design.md`, `specs/**`, `tasks.md`. Exact errors and event orders from design/specs — do not invent limits/defaults.

**Operational rules (from `tasks.md` header):** Phase C = tasks 0–7 on feature branch; Phase D = task 8 on master. One Shell = one command; `required_permissions: ["all"]`; `block_until_ms >= 90000`. Never stage foreign/dotfile paths (`queue.md`, `dev/**`, `.agents/**`, `.cursor/**`, archive `.openspec.yaml`). Tick each tasks checkbox after its gate; log every red run in `apply.md`. Always prefer `tasks.md` detail over this skeleton.

---

## Task 0: Pre-flight

- [ ] **Step 1:** Confirm branch `kanban-13-run-history`, no worktree, change dir present, no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] **Step 2:** `bun test` exit 0 baseline; record in `apply.md`.

## Task 1: Domain (tests → impl)

- [ ] **Step 1:** Author red domain suites listed in `tasks.md` §1.1 (`runHistoryDomain`, extend persistence/review/session domain tests).
- [ ] **Step 2:** Run `bun test tests/runHistoryDomain.test.ts` (and extended files); observe red; log in `apply.md`.
- [ ] **Step 3:** Implement types + helpers + writers in `src/domain/board.ts` / `events.ts` / `index.ts` per design §1–4a and locked append orders.
- [ ] **Step 4:** Green domain tests + `bun run lint`.

## Task 2: Store + cardEvents

- [ ] **Step 1:** Red store/event/label tests (`tasks.md` §2.1).
- [ ] **Step 2:** Implement `boardRepository.ts` parse/serialize + `cardEvents.ts` labels.
- [ ] **Step 3:** Green + lint.

## Task 3: Service

- [ ] **Step 1:** Red service tests for wire/show/counts (`tasks.md` §3.1).
- [ ] **Step 2:** Implement `src/service/main.ts`; `bun run build` for `service/main.js`.
- [ ] **Step 3:** Green service tests + lint.

## Task 4: Plugin

- [ ] **Step 1:** Red plugin tests (`tasks.md` §4.1).
- [ ] **Step 2:** Implement `src/plugin/index.ts`; rebuild `plugin/index.js`.
- [ ] **Step 3:** Green plugin tests.

## Task 5: Guest UI

- [ ] **Step 1:** Red panel/page/CSS/session oversize tests (`tasks.md` §5.1) — include `DetailState.completePrompt` / `holdsDrafts` / Escape / `cardHasOpenRunAttempt` / handoff omit-when-blank.
- [ ] **Step 2:** Implement `boardReady.ts`, `surfaceRenderer.ts`, CSS (and purity peers as needed); wire `onCompleteCard`; Done bypass; runs section; Unassign gate; session copy.
- [ ] **Step 3:** After Task 4 green, rebuild `panel/*.js`; green guest suites + lint; confirm zero `saveBoard(`.

## Task 6: Full quality

- [ ] **Step 1:** Purity/style/allowed-controls suites (`tasks.md` §6.1) including `cardDependencies`/`formatTime` contracts.
- [ ] **Step 2:** `bun test`; `bun run format`; `bun run typecheck`; `bun run lint`.

## Task 7: Apply / verify / commit

- [ ] **Step 1:** `bun run check` exit 0.
- [ ] **Step 2:** Write `apply.md` (red→green + downstream 14/18/19 + no overload `completionSummary`) and `verify.md` (Purpose + bulk-rule note); tick all `tasks.md` boxes; `openspec validate kanban-13-run-history`.
- [ ] **Step 3:** Stage explicit pathspecs per `tasks.md` §7.4 (`src`/`tests`/`panel`/`openspec/changes/kanban-13-run-history`, never `.openspec.yaml`; `package.json`/`service`/`plugin`/`scripts` only if changed); commit `feat(kanban-13): run attempt history and completion handoff`.

## Task 8: Merge / archive (master)

- [ ] **Step 1:** `git checkout master`; `git merge --no-ff kanban-13-run-history -m "Merge branch 'kanban-13-run-history'"`.
- [ ] **Step 2:** `openspec archive kanban-13-run-history --yes`; fix TBD Purpose from `verify.md`.
- [ ] **Step 3:** Stage `openspec/specs` + `openspec/changes` only; commit `chore(kanban-13): sync specs and archive change`; `bun run check` green.

### Commit policy

No intermediate commits. Specs commit already landed on the feature branch before apply. One feat commit after verify; one chore commit after archive. Never stage foreign/dotfile paths.
