# kanban-16-live-board Implementation Plan

> **For agentic workers:** Follow `tasks.md` checkboxes. Use TDD (red → green). Commits only: Phase B planning, Phase C `7.4`, Phase D `8.3`. No worktree, no push, no PR.

**Goal:** Live session status on `running` cards plus panel-only unread `done`/`blocked` badges with contiguous event `seq`, without re-owning `board-changed` reload or auto-completing cards when sessions end.

**Architecture:** Domain/store stamp `seq` on every append; service upgrades legacy logs inside `openCatalog()`. Guest `boardReady` takes required `surface`; panel owns unread cursors + `setBadge`. Session registry uses `listSessions` once + `onSessions` from `src/host/sessions.ts` only. After the existing document reload succeeds, only resync sessions and (panel) recompute badge.

**Tech Stack:** TypeScript strict, Bun tests, OpenChamber SDK (`onSessions`, `setBadge`), host service JSON catalog, Biome.

**Specs:** `openspec/changes/kanban-16-live-board/specs/**`. **Design:** `design.md`.

---

## Phase B: Branch + planning commit

- [ ] On `master`, confirm expected dirty-only foreign files; `git checkout -b kanban-16-live-board`.
- [ ] Stage `openspec/changes/kanban-16-live-board/` pathspecs only; commit why these specs exist.

## Task 0: Pre-flight

- [ ] Confirm branch `kanban-16-live-board`, create `apply.md` stub, run `bun test`, record baseline.
- [ ] Stop if unexpected dirty files under `src/` / `tests/` / `panel/`.

## Task 1: Event `seq`

- [ ] **1.1 Red:** Add/extend tests (e.g. `tests/eventSeqDomain.test.ts`, store + service cases) covering contiguous assign, reject bad seq, upgrade-on-read, migrate→document, timeline ignores seq.
- [ ] Record red in `apply.md`.
- [ ] **1.2 Green:** Add `seq` to `BoardEvent` union; shared assign helper used by `applyBoardCommand` + catalog append + migrate; parsers/serializers require contiguous seq; `openCatalog` upgrade path; rebuild `service/main.js`.
- [ ] `bun test` targeted files green; lint clean. **No commit.**

## Task 2: Sessions helper + surface deps

- [ ] **2.1 Red:** Helper API tests; update style-ban suites for `listSessions`/`onSessions`/`startSession`/`openSession` allowlist; planned `boardReady` import path scan.
- [ ] **2.2 Green:** Export subscribe helper from `src/host/sessions.ts`.
- [ ] **2.3 Red:** `createBoardReady` requires `{ surface }`; panel/page entrypoint expectations; page never badge.
- [ ] **2.4 Green:** `BoardReadyDeps`; update `panel.ts` / `page.ts`; update all `tests/**` `createBoardReady` call sites to `{ surface }`. **No commit.**

## Task 3: Unread badge

- [ ] **3.1 Red:** Pure unread math helpers + `boardReady` integration with fakeHost `setBadge` and multi-GET documents; clear protocol / own-apply / foreign recompute / 404 vs 500 / host reset / selection unchanged.
- [ ] **3.2 Green:** Implement cursor storage + panel-only badge wiring. **No commit.**

## Task 4: Live session UI

- [ ] **4.1 Red:** Registry from selected-board running cards only; tile + detail projections; no apply from listener; tear-down.
- [ ] **4.2 Green:** `setSessionProjections` (or equivalent) in `SurfaceRenderer`; wire registry after loads; rebuild `panel/*.js`. **No commit.**

## Task 5: Live refresh hooks

- [ ] **5.1 Red:** Assert single existing reload then hooks; filters/`searchDraft`; overlay keep/drop.
- [ ] **5.2 Green:** Post-reload order paint → session resync → panel clear (once) → badge recompute; do not rewrite `onServiceEvent` reload ownership. **No commit.**

## Task 6: Full suite

- [ ] Purity/source scans per `tasks.md` §6.1.
- [ ] `bun test`; `bun run format`; `bun run typecheck`; `bun run lint`.

## Task 7: Verify + Phase C commit

- [ ] `bun run check`.
- [ ] Finalize `apply.md`; write `verify.md` (Purpose for `live-board` + modified caps); `openspec validate kanban-16-live-board`.
- [ ] Stage explicit pathspecs only; commit `feat(kanban-16): live session status and unread panel badges`.

## Task 8: Phase D

- [ ] Merge `--no-ff` into `master`; `openspec archive --yes`; fix TBD Purpose; commit `chore(kanban-16): sync specs and archive change`; `bun run check` green.

## Downstream notes

- Slice 17: triage LLM. Slice 18: dispatcher. Slice 19: prune MUST renumber `seq` to `1..n`. Do not re-own board reload.
