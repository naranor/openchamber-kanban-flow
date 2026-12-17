Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (already done before apply) creates branch `kanban-15-multi-board` and commits planning artifacts. Phase C = sections `0`–`7` on that branch (no git worktree). Phase D = section `8` on `master`.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`; preference key `kanban-flow.selected-board-slug` is UI-only (never board/events SoT).
- Root SoT filename stays `board-document.json` at data-dir root (catalog envelope); single write helper; mutex covers legacy upgrade + mutate; Bearer on all routes including `/health`, `/v1/boards`, document, cards, migrate, apply.
- `APPLY_TYPES` length **22**; plugin tools remain **10** with required `boardSlug` (no fallback to `default`).
- No unapproved limits/defaults/lint silence/`--no-verify`/push/PR/worktree/dotfile staging.

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-15-multi-board` (created in Phase B; no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Catalog domain + applyBoardCatalogCommand + events

- [x] 1.1 Write domain/catalog tests (red) e.g. `tests/multiBoardDomain.test.ts` (+ persistence domain extensions as needed):
  - Slug regex; invalid slug → `Invalid board slug`; blank name → `Board name is required`; name stored trimmed; description verbatim (no trim), including leading/trailing spaces kept.
  - `default` / `Default` / `""` always present; archive `default` → `Cannot archive the default board`; duplicate slug → `Board slug already exists: …`.
  - create/archive/restore/rename success + errors (`Board is already archived`, `Board is not archived`); rename blank/whitespace name → `Board name is required`; rename stores trimmed name; description types/verbatim on rename.
  - Lifecycle events `board.created|archived|restored|renamed` payloads and first-event-on-create.
  - Parent link on board A with parent id only on board B ≡ missing parent.
  - Barrel exports; domain purity; `applyBoardCommand` still eighteen card commands only; lifecycle via `applyBoardCatalogCommand`.
- [x] 1.2 Implement catalog helpers + `applyBoardCatalogCommand` + event kinds until domain tests + lint green.

## 2. Store catalog parse/serialize + timeline labels

- [x] 2.1 Store tests (red): catalog round-trip; reject non-array/empty `boards`, duplicate slug, missing `default`, two `default`s, archived `default`, `archived:false` / wrong archived type, non-string/blank name, invalid nested board/events; legacy shape detection helper if exported; timeline labels for board.*; description verbatim round-trip.
- [x] 2.2 Implement store serialize/deserialize + `cardEvents.ts` labels until green + lint.

## 3. Service catalog routes / upgrade / wire

- [x] 3.1 Service tests (red):
  - Manifest still declares service/plugin; `listen.json` only `port`+`token`; root catalog SoT.
  - Migrate empty sides / `events: null|[]`; partial omitted-side → 400 no write/emit; existing file migrate no-op; corrupt catalog → error no repair.
  - Legacy upgrade-on-read under mutex exactly one write/emit `{ at }`.
  - Missing file: `GET /v1/boards`, `GET /v1/document?boardSlug=default`, card apply with `boardSlug` → 404 migrate message, **no create**, **no emit**; blank `boardSlug` on document → 400 even if file missing.
  - `GET /v1/boards`; document/cards require `boardSlug`; show JSON parents/block/run fields scoped to that board; archived card ops / archive/rename targets 404 or domain errors per matrix; `restoreBoard` allowed on archived.
  - APPLY_TYPES 22; reject guest `nowIso`, createCard `id`, `createBoard` with top-level `boardSlug`, `renameBoard` with `slug` key, extra keys → `Invalid apply wire` no write/emit.
  - Lifecycle wires + HTTP responses always include boolean `archived` (storage omits false); card apply requires `boardSlug`; success emit `kanban-flow.board-changed` `{ at }`.
  - Bearer 401 on `/health`, `/v1/boards`, document, cards, migrate, apply.
- [x] 3.2 Implement `src/service` → rebuild `service/main.js`; lint green; pre-change service tests remain to be migrated.

## 4. Plugin boardSlug on all ten tools

- [x] 4.1 Plugin tests (red): every tool schema requires `boardSlug`; missing/blank names `boardSlug` and no mutate; show uses `?boardSlug=`; apply tools send top-level `boardSlug`; no fallback to `default`; tool count still 10; discovery failures unchanged.
- [x] 4.2 Implement `src/plugin/index.ts` → `plugin/index.js`; pre-change plugin tests remain to be migrated.

## 5. Guest UI switcher + boardReady scoping

- [x] 5.1 Panel/page tests (red):
  - Preference resolve/`default` recovery; two independent guest storages — switcher on A does not change B’s selection.
  - Switcher options = non-archived only; empty selected board shows eight zero columns; switching boards changes visible cards.
  - Both surfaces: `form.board-create`, `form.board-rename` (name+description), archive, restore dialog; create/rename validation errors stay in form (selection unchanged on rename error); empty restore dialog message; create selects new board; rename success keeps selection + repaints identity; archive recovers to `default`; restore selects restored.
  - `applyAndSave` sends `boardSlug`; after migrate zero `storage.get/set` for board/events SoT; courier sends `events: []` when events key missing; migrate failure + Retry; service event reload + archive collision; zero `saveBoard(`; filters/label/deps per board; support helpers for catalog + `boardSlug`.
- [x] 5.2 Implement `boardReady.ts` + `surfaceRenderer.ts` (+ CSS as needed); rebuild `panel/*.js`; pre-change surface tests remain to be migrated.

## 6. Purity, format, full suite

- [x] 6.1 Re-run purity/source suites: domain purity, zero `saveBoard(`, root filename obligation, APPLY_TYPES 22, plugin tool count 10.
- [x] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Finalize `apply.md` red→green log. Downstream notes: 16 must not re-own board reload; 20 keeps `board-document.json` at root (attachments beside it); no global active board.
- [x] 7.3 Write `verify.md` with Purpose text for new/changed specs; tick checkboxes; `openspec validate kanban-15-multi-board`.
- [x] 7.4 Confirm `panel/*.js`, `service/main.js`, `plugin/index.js` rebuilt; stage **explicit file pathspecs only** under `src` `tests` `panel` `openspec/changes/kanban-15-multi-board` (never directory-wide `openspec/changes`, never `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; verify `git diff --cached --name-only` has no foreign/dotfiles; commit `feat(kanban-15): multi-board catalog switcher and lifecycle`.

## 8. Phase D (master)

- [x] 8.1 `git checkout master`; `git merge --no-ff kanban-15-multi-board -m "Merge branch 'kanban-15-multi-board'"`.
- [x] 8.2 `openspec archive kanban-15-multi-board --yes`; replace TBD Purpose in new main specs from verify.md.
- [x] 8.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never queue.md / `.agents/**` / `.cursor/**` / archive yaml / `test-out.xml` / `dev/**`); verify cached names; commit `chore(kanban-15): sync specs and archive change`; `bun run check` green on master.
