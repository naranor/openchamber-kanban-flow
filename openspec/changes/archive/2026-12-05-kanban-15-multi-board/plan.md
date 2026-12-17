# kanban-15-multi-board Implementation Plan

> **For agentic workers:** `tasks.md` is the authoritative checkbox gate list. This plan expands those gates into TDD micro-steps. No worktree. No intermediate commits. Phase C commit only at task **7.4**. Follow Shell/dirty/purity rules in the `tasks.md` preamble.

**Goal:** Multi-board catalog in root `board-document.json` with switcher/create/rename/archive/restore, per-client selection, and required `boardSlug` on card apply/plugin tools.

**Architecture:** Service sole writer upgrades legacy `{ board, events }` to a catalog `{ boards: [...] }` under the mutex; card commands stay on `applyBoardCommand` for one board; lifecycle uses `applyBoardCatalogCommand`; guests keep UI preference `kanban-flow.selected-board-slug` and never write board SoT via `saveBoard(`.

**Tech Stack:** TypeScript strict, Bun test/build, Biome, OpenChamber SDK UI, host service + OpenCode plugin.

**Specs:** `openspec/changes/kanban-15-multi-board/specs/**`; **Design:** `design.md`.

---

## Task 0: Pre-flight (`tasks.md` 0.1)

- [ ] Confirm branch `kanban-15-multi-board`, change dir present, no unexpected dirty under `src/`/`tests/`/`panel/`.
- [ ] Create `apply.md` stub; `bun test` baseline green; record baseline.

## Task 1: Domain catalog (`tasks.md` 1.1–1.2)

- [ ] Red `tests/multiBoardDomain.test.ts`: slug regex; trimmed name; verbatim description; `default` permanence; archive/restore/rename errors; lifecycle event payloads; cross-board parent ≡ missing; purity; `applyBoardCommand` still 18 card types; `applyBoardCatalogCommand` for four lifecycle types.
- [ ] Implement catalog types/helpers + events + barrel exports until green + lint; log red→green in `apply.md`.

## Task 2: Store + cardEvents (`tasks.md` 2.1–2.2)

- [ ] Red store tests: catalog round-trip; reject empty/non-array boards, duplicate/missing/extra `default`, archived `default`, `archived:false`, bad name types, invalid nested board/events; board.* timeline labels.
- [ ] Implement catalog parse/serialize + labels until green + lint; log in `apply.md`.

## Task 3: Service (`tasks.md` 3.1–3.2)

- [ ] Red service tests: manifest + `listen.json` shape; migrate empty/`null`/`[]`/partial; legacy upgrade once under mutex; missing file → 404 no create/emit on boards/document?boardSlug=/apply; blank boardSlug → 400 before file check; `/v1/boards`; show JSON scoped; archived matrix; APPLY_TYPES 22; reject nowIso/create id/createBoard+boardSlug/rename+slug/extras; HTTP `archived` always boolean while storage omits false; emit `{ at }`; Bearer on all routes.
- [ ] Implement service; rebuild `service/main.js`; green + lint; log in `apply.md`.

## Task 4: Plugin (`tasks.md` 4.1–4.2)

- [ ] Red: all 10 tools require `boardSlug`; blank fails; show query; apply top-level slug; no `default` fallback; discovery unchanged.
- [ ] Implement plugin; rebuild `plugin/index.js`; green; log in `apply.md`.

## Task 5: Guest UI (`tasks.md` 5.1–5.2)

- [ ] Red: preference/`default` recovery; two-client selection isolation; switcher excludes archived; eight empty columns + switch changes cards; `form.board-create`/`form.board-rename` on both surfaces; create/rename validation stays in form; empty restore message; rename success keeps selection; apply sends `boardSlug`; post-migrate no board/events storage SoT; courier `events: []`; migrate Retry; archive collision; zero `saveBoard(`; support helpers.
- [ ] Implement `boardReady.ts` + `surfaceRenderer.ts` (+ CSS); rebuild `panel/*.js` after plugin green; lint; log in `apply.md`.

## Task 6: Full suite (`tasks.md` 6.1–6.2)

- [ ] 6.1 Purity/source suites (zero `saveBoard(`, root filename, APPLY_TYPES 22, 10 tools).
- [ ] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## Task 7: Apply / verify / commit (`tasks.md` 7.1–7.4)

- [ ] 7.1 `bun run check` exit 0.
- [ ] 7.2 Finalize `apply.md` (downstream 16 reload / 20 root file / no global active).
- [ ] 7.3 Write `verify.md`; tick tasks; `openspec validate kanban-15-multi-board`.
- [ ] 7.4 Stage explicit file pathspecs only; verify cached names; commit `feat(kanban-15): multi-board catalog switcher and lifecycle`.

## Task 8: Phase D (`tasks.md` 8.1–8.3)

- [ ] 8.1 `git checkout master`; `git merge --no-ff kanban-15-multi-board`.
- [ ] 8.2 `openspec archive kanban-15-multi-board --yes`; replace TBD Purpose from verify.md.
- [ ] 8.3 Stage explicit archive/spec paths only; chore commit; `bun run check` green.

---

## Notes

- Exact wires/errors locked in specs/design — do not invent variants or fall back to `default` for plugins.
- Never stage foreign dirty files from `tasks.md` dirty-file rule.
- `userLabel` and filters stay per `BoardState` inside each catalog entry.
