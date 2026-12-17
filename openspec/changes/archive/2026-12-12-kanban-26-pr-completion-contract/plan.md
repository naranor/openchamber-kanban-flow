# kanban-26-pr-completion-contract Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task. Run on branch `kanban-26-pr-completion-contract` (no worktree). Follow `tasks.md` checkboxes and record red→green in `apply.md`.

**Goal:** Optional `prCompletionContract` / sticky `prBoundUrl` on cards; service-owned required-checks gate before existing-card `done` when either field is set; sticky bind on first green; reject journal + HTTP 400; unavailable production port (no invented GitHub client).

**Architecture:** Pure domain owns `prCompletionContract`/`prBoundUrl`, `updateCard` shape rules, and internal `BoardCommand` `recordPrCompletionRejected` via `applyBoardCommand` → `BoardCommandResult` (not a bare `→ BoardState` helper). Store round-trips fields/events. Service injects required `PrCompletionChecksPort`, gates `completeCard` / `moveCard`→`done` iff contract and/or `prBoundUrl` (neither → skip), post-processes first `prBoundUrl` after green, carves out PR-reject write+emit+400. Guest UI edits contract via `updateCard`; plugin show/complete surface fields and errors. Production wires unavailable adapter in `main.ts`.

**Tech Stack:** TypeScript strict, Bun tests, `@openchamber/sdk` ServiceHost (no PR APIs), existing sole-writer apply mutex.

**Refs:** `design.md`, `specs/**`, `tasks.md`, queue §26.

Exact strings: `Invalid pull request completion contract`, `Invalid apply wire`, `Pull request checks are inaccessible`, `No open pull request for owner/repo`, `Ambiguous open pull requests for owner/repo`, `Goal judge match required`.

---

## Task 0: Pre-flight

- [ ] **Step 1:** Confirm branch `kanban-26-pr-completion-contract`; no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] **Step 2:** Write `apply.md` stub (branch, no worktree, empty red→green log).
- [ ] **Step 3:** `bun test` baseline exit 0; record in `apply.md`.

---

## Task 1: Domain fields + reject command + updateCard

- [ ] **Step 1:** Add failing `tests/prCompletionContractDomain.test.ts` covering omit-when-unset, field order after goal hashes, URL/`owner/repo` shape, clear clears bind, sticky non-clear edit, key-absent, `CardUpdatedField`, `recordPrCompletionRejected` BoardCommandResult, not in APPLY_TYPES, lineage preserve, purity.
- [ ] **Step 2:** Run `bun test tests/prCompletionContractDomain.test.ts` — expect red; log in `apply.md`.
- [ ] **Step 3:** Extend `TaskCard` with `prCompletionContract?` / `prBoundUrl?`; `UpdateCardInput` / `updateCard` in `src/domain/board.ts`; add `prCompletionContract` to `CardUpdatedField`; add `recordPrCompletionRejected` to `BoardCommand` union + `applyBoardCommand` case in `src/domain/events.ts` returning `BoardCommandResult`; export from barrel.
- [ ] **Step 4:** Re-run until green; tick `1.1`/`1.2`.

---

## Task 2: Store round-trip

- [ ] **Step 1:** Add failing `tests/prCompletionContractStore.test.ts` for PR fields + `card.pr_completion_rejected` parse/serialize, malformed payloads/types, lineage+PR round-trip.
- [ ] **Step 2:** `bun test tests/prCompletionContractStore.test.ts` — red; log.
- [ ] **Step 3:** Update `src/store/boardRepository.ts` parse/serialize for task PR keys and rejection events.
- [ ] **Step 4:** Green; tick `2.1`/`2.2`.

---

## Task 3: Service port + done gate

- [ ] **Step 1:** Add failing `tests/prCompletionContractService.test.ts` covering every case listed in `tasks.md` §3.1 (unavailable, skip empty, green bind, sticky bound-url query, reject carve-out, invalid green.prUrl, throw→inaccessible, repo reasons, move gates, re-complete, goal before/after match, blank-summary no-write, run-history no close, wire forbids, show JSON, swarm skip, multi-board, APPLY_TYPES length 35).
- [ ] **Step 2:** `bun test tests/prCompletionContractService.test.ts` — red; log.
- [ ] **Step 3:** Add `src/service/prCompletionChecks.ts` (port types + `createUnavailablePrCompletionChecksPort`).
- [ ] **Step 4:** Require `prCompletionChecks` on `ServiceAppOptions`; implement gate order from `design.md` Decision 3 in `src/service/app.ts`; post-process bind on green; PR-reject write+emit+400; wireCommand/`updateCard`/`createCard` key rules; show JSON omit-when-unset.
- [ ] **Step 5:** Wire unavailable port in `src/service/main.ts`; `bun run build` (service); re-run tests until green; tick `3.1`/`3.2`.

---

## Task 4: Guest UI + plugin

- [ ] **Step 1:** Add failing guest/plugin tests per `tasks.md` §4.1 (`data-testid`, bound URL, save spread, draft summary on 400, timeline label, live events refresh, zero `saveBoard(`, `kanban_show` lines, CSS).
- [ ] **Step 2:** Red run; log.
- [ ] **Step 3:** Implement detail chrome in `src/ui/surfaceRenderer.ts` (+ related), `formatEventSummary` in `src/ui/cardEvents.ts`, `boardReady` spread, `panel/style.css`, plugin show/complete in `src/plugin/index.ts`.
- [ ] **Step 4:** Rebuild panel/page/plugin; green; tick `4.1`/`4.2`.

---

## Task 5: Cross-cutting + format

- [ ] **Step 1:** Bulk isolation + `BOARD_COLUMNS` equals living eight-status constant from `src/domain` (red **or** confirm-green per `tasks.md` 5.1) + confirm goal/swarm/tenant suites.
- [ ] **Step 2:** Separate Shell: `bun test`.
- [ ] **Step 3:** `bun run format`.
- [ ] **Step 4:** `bun run typecheck`.
- [ ] **Step 5:** `bun run lint`. Tick `5.1`/`5.2`.

---

## Task 6: Apply / verify / feat commit

- [ ] **Step 1:** `bun run check` exit 0.
- [ ] **Step 2:** Finalize `apply.md` (red→green + downstream notes: hotspot 27; real host adapter later).
- [ ] **Step 3:** Write `verify.md` Purpose for all delta specs; tick boxes; `openspec validate kanban-26-pr-completion-contract`.
- [ ] **Step 4:** `bun run build`; stage **explicit file pathspecs only** (never whole change dir; never `.openspec.yaml`); commit `feat(kanban-26): PR completion contract gate`.

---

## Task 7: Phase D master

- [ ] **Step 1:** `git checkout master`.
- [ ] **Step 2:** `git merge --no-ff kanban-26-pr-completion-contract -m "Merge branch 'kanban-26-pr-completion-contract'"`.
- [ ] **Step 3:** `openspec archive kanban-26-pr-completion-contract --yes`; fix TBD Purpose from `verify.md`.
- [ ] **Step 4:** Stage explicit paths under `openspec/specs` + `openspec/changes` for this archive only (never foreign files; never untracked `.openspec.yaml`); commit `chore(kanban-26): sync specs and archive change`; `bun run check` green.
