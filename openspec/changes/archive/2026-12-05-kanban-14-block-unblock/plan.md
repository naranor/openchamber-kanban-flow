# kanban-14-block-unblock Implementation Plan

> **For agentic workers:** `tasks.md` is the authoritative checkbox gate list. This plan expands those gates into TDD micro-steps. No worktree. No intermediate commits. Phase C commit only at task **7.4**. Follow Shell/dirty/purity rules in the `tasks.md` preamble.

**Goal:** Typed `blockCard`/`unblockCard` with retry→triage, dependency→todo, agent tools, and product block prompt on both surfaces via sole-writer apply.

**Architecture:** Pure domain owns fields and transitions; store parses/serializes; service APPLY_TYPES 18; plugin tools 10; guest UI intercepts blocked moves into a prompt and unblocks via apply-only handlers. Reuse `openParentsOf` for dependency/unblock routing (no duplicated graph walk).

**Tech Stack:** TypeScript strict, Bun test/build, Biome, OpenChamber SDK UI, host service + OpenCode plugin.

**Specs:** `openspec/changes/kanban-14-block-unblock/specs/**`; **Design:** `design.md`.

---

## Task 0: Pre-flight (`tasks.md` 0.1)

- [ ] Confirm branch `kanban-14-block-unblock`, change dir present, no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] `bun test` baseline green; record in `apply.md`.

## Task 1: Domain (`tasks.md` 1.1–1.2)

- [ ] Red `tests/blockUnblockDomain.test.ts`: validation errors; omit≡needs_input; first R→blocked count=1; same R after unblock→triage; spaced reason; different S; dependency open/closed; unblock destinations; typed block from running summary; already-in-triage; block from review omits reviewSummary; complete clears keys; raw in/out parity; event orders.
- [ ] Red non-mutation: `returnFromReview`, `heartbeatCard`, `setBoardFilters`, `linkCardParent`, comments, plain `moveCard`, `unblockCard` do not reset `blockRetryCount`.
- [ ] Red `tests/cardMove.test.ts`: `CONFIRMED_MOVE_COLUMNS=['done','archived']`, `moveNeedsConfirmation('blocked')===false`, raw move in/out blocked per card-move delta (no retry field create/increment on raw in).
- [ ] Red `tests/boardPersistenceDomain.test.ts`: BoardCommand **18**, apply orders for block/unblock/dependency.
- [ ] Red extend `tests/runHistoryDomain.test.ts` / `tests/reviewHandoffDomain.test.ts` as needed.
- [ ] Implement domain: `blockCard`/`unblockCard`, fields, `completeCard` omit block keys, `moveCard` raw parity + CONFIRMED columns, `applyBoardCommand`, barrel exports — until green + lint.
- [ ] Record every red→green in `apply.md`.

## Task 2: Store + cardEvents (`tasks.md` 2.1–2.2)

- [ ] Red `tests/boardPersistenceStore.test.ts`: key order after `runAttempts`; pairing; reject blockType/from-review when column≠blocked; event round-trip + malformed → `Invalid event record: malformed fields`; labels; `eventsForCard` includes new kinds.
- [ ] Update `tests/boardPersistenceSource.test.ts` when `cardEvents.ts` needs `'blocked'` literals for labels (required if source suite fails).
- [ ] Implement store + `cardEvents.ts` until green + lint; record in `apply.md`.

## Task 3: Service (`tasks.md` 3.1–3.2)

- [ ] Red: APPLY_TYPES 18; exact wire keys; blank reason → domain error; extra keys/`nowIso` → `Invalid apply wire`; success block/unblock → 200 + persist + emit; show optional block fields; mutex/Bearer/404 unchanged.
- [ ] Implement service; rebuild `service/main.js`; green + lint; record in `apply.md`.

## Task 4: Plugin (`tasks.md` 4.1–4.2)

- [ ] Red `tests/plugin.test.ts`: 10 tool ids; success block/unblock; blank reason / invalid type local; unblock non-blocked error; move→blocked names `kanban_block`; source blocked names `kanban_unblock`; archived permanent not-available; show review→block→runs; complete-from-blocked clears memory; discovery failures unchanged.
- [ ] Implement plugin; rebuild `plugin/index.js`; green; record in `apply.md`.

## Task 5: Guest UI (`tasks.md` 5.1–5.2)

- [ ] Red in `movePrompt`/`moveButtons`/`cardDrag`/`cardDetail`/`cardEditing`/`support/panel` (+ style suites): confirm columns; drag+Move-to block prompt; default `needs_input`; always send type; blank stays; Unblock always on blocked incl. raw; refuse leave via move; complete-to-done OK; `section.card-block` after runs; edit omits; Escape complete→review→block→move; holdsDrafts/canMove; column header no reason/prompt; timeline labels; CSS contract; allowed-controls; both surfaces; zero `saveBoard(`.
- [ ] Implement `boardReady.ts` + `surfaceRenderer.ts` + CSS; rebuild `panel/*.js` **after** plugin green; lint; record in `apply.md`.

## Task 6: Full suite (`tasks.md` 6.1–6.2)

- [ ] 6.1 Purity/source/style suites green (incl. block exclusions + CSS + source adjustments).
- [ ] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## Task 7: Apply / verify / commit (`tasks.md` 7.1–7.4)

- [ ] 7.1 `bun run check` exit 0.
- [ ] 7.2 Finish `apply.md` (branch, no worktree, full red→green; downstream 15 / 18 park→same block semantics).
- [ ] 7.3 Write `verify.md` (Purpose texts); tick tasks; `openspec validate kanban-14-block-unblock`.
- [ ] 7.4 Confirm rebuilt panel/service/plugin; stage explicit pathspecs only; commit `feat(kanban-14): typed block unblock and agent tools`.

## Task 8: Phase D (`tasks.md` 8.1–8.3)

- [ ] 8.1 `git checkout master`; `git merge --no-ff kanban-14-block-unblock`.
- [ ] 8.2 `openspec archive kanban-14-block-unblock --yes`; replace TBD Purpose from verify.md.
- [ ] 8.3 `git add openspec/specs openspec/changes` (never foreign dirty); chore commit; `bun run check` green.

---

## Notes

- Exact errors/event orders locked in specs/design — do not invent variants.
- UI always sends selected `blockType`; agent may omit (≡ needs_input).
- Never stage foreign dirty files from `tasks.md` dirty-file rule.
