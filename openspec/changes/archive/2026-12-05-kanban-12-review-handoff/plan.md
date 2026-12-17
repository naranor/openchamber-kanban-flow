# kanban-12-review-handoff Implementation Plan

> **For agentic workers:** Follow `tasks.md` gates and this plan. SFF overrides: no git worktree; no intermediate commits; Phase C commit is `tasks.md` `7.4` only; Phase D on `master` is `8.x`.

**Goal:** Add request-review / return-from-review handoff with own card fields, both-surface UI, and two agent tools on the sole-writer service path — without overloading `completionSummary` or touching block-retry.

**Architecture:** Pure domain commands `requestReview` / `returnFromReview` own field lifecycle and events; store parse/serialize + `cardEvents` labels; service allowlist grows to 16; guest handlers use existing `applyAndSave`; plugin grows to 8 tools and rejects `kanban_move`→`review`.

**Tech Stack:** TypeScript strict, Bun test, Biome, OpenChamber service/plugin IIFE/ESM builds.

**References:** `design.md`, `specs/**`, living `src/domain/board.ts` (`completeCard` / `moveCardInternal`), `src/service/main.ts` (`APPLY_TYPES` / `wireCommand`), `src/plugin/index.ts`, `src/ui/boardReady.ts` / `surfaceRenderer.ts`.

---

## Task 0: Pre-flight

- [ ] Confirm branch `kanban-12-review-handoff`, no worktree, planning committed, no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] `bun test` green as baseline.

## Task 1: Domain (tests → code)

- [ ] Add `tests/reviewHandoffDomain.test.ts` covering validation order, success events, parent-change return destination, lifecycle matrix, non-mutation, no block-retry field, living `completeCard` open-parent Done gate unchanged, purity.
- [ ] Run `bun test tests/reviewHandoffDomain.test.ts` — expect red; log in `apply.md`.
- [ ] Implement in `src/domain/board.ts` + `events.ts` + exports (`RequestReviewInput`, `ReturnFromReviewInput`, commands).
- [ ] Reuse move internals carefully; clear/set fields per design matrix; exact error strings from design.
- [ ] Green + `bun run lint`.

## Task 2: Store + cardEvents

- [ ] Extend store/event tests for canonical key order, malformed/null reject, unknown-key strip, event round-trips/`eventsForCard`, exact labels.
- [ ] Red → implement `boardRepository` parse/serialize + `cardEvents.ts` formatters.
- [ ] Green + lint.

## Task 3: Service

- [ ] Extend `tests/service.test.ts` for 16 types, wire rejection matrix (writes=0/emits=0), show optional review fields omit when unset (never null; parents unchanged), Bearer, mutex.
- [ ] Red → update `APPLY_TYPES`, `wireCommand`, show JSON in `src/service/main.ts`.
- [ ] Rebuild `service/main.js`; green + lint.

## Task 4: Guest UI

- [ ] Add/extend panel tests for DOM order (description → `section.card-review` → deps), buttons, texts, prompts, Escape, intercept only `running`→`review`, both surfaces, zero `saveBoard(`, no SoT storage on review apply.
- [ ] Red → `BoardHandlers` + `boardReady` apply wires; `surfaceRenderer` section/prompt/intercept; CSS.
- [ ] Rebuild `panel/main.js` + `panel/page.js`; green + lint.

## Task 5: Plugin

- [ ] Extend `tests/plugin.test.ts` for 8 tools, local blank reject, move→review gate, show lines, discovery matrix.
- [ ] Red → `src/plugin/index.ts`; rebuild `plugin/index.js`; green.

## Task 6: Full quality

- [ ] Rebuild all bundles; confirm purity/allowed-controls/manifest gates including `APPLY_TYPES` length 16 and plugin tool count 8.
- [ ] `bun test`; `bun run format`; `bun run typecheck`; `bun run lint`.

## Task 7: Apply / verify / feat commit

- [ ] `bun run check` exit 0.
- [ ] Write `apply.md` + `verify.md` (Purpose texts for new/changed specs covering all eight delta files under `specs/**`).
- [ ] Tick `tasks.md` boxes; `openspec validate kanban-12-review-handoff`.
- [ ] Stage explicit non-dotfile pathspecs under `src` `tests` `panel` `openspec/changes/kanban-12-review-handoff` (+ `package.json`/`service`/`plugin`/`scripts` if changed); never stage `.openspec.yaml`/dotfiles; commit `feat(kanban-12): review handoff request and return for changes`.

## Task 8: Phase D on master

- [ ] Checkout `master`; `git merge --no-ff kanban-12-review-handoff -m "Merge branch 'kanban-12-review-handoff'"`.
- [ ] `openspec archive kanban-12-review-handoff --yes`; fix TBD Purpose.
- [ ] Stage `openspec/specs` + `openspec/changes` only (never queue.md/.agents/.cursor/archive yaml/dev); commit `chore(kanban-12): sync specs and archive change`; `bun run check` green.

### Commit policy

- No commits between Task 1–6.
- Specs already committed before apply (Phase B).
- Implementation commit = Task 7.4 only.
- Archive commit = Task 8.3 only.
- Never stage foreign dirty files listed in `tasks.md`.
