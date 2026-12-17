Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md`. Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md`.

Phases: Phase C = sections `0`–`7` on branch `kanban-12-review-handoff` (no git worktree). Phase D = section `8` on `master`.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage `openspec/goals/hermes-kanban-board/queue.md`, `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity (comments included):
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`.
- `surfaceRenderer.ts` / `cardDependencies.ts` / `cardEvents.ts` / `formatTime.ts`: keep banned-regex and `focus(` contracts; exclude `.card-review` from base allowed-controls like session/deps.
- Service: exactly one document write helper; mutex; Bearer on all routes; `APPLY_TYPES` length **16**.
- Plugin: self-contained; tool count **8**; discovery unchanged; local blank validation before HTTP for new tools.
- Never overload `completionSummary`; never invent/increment `blockRetryCount`; no unapproved limits/defaults/lint silence/`--no-verify`/push/PR/worktree.

## 0. Pre-flight

- [x] 0.1 On branch `kanban-12-review-handoff` (no worktree), confirm committed planning artifacts, clean unexpected dirty paths under `src/`/`tests/`/`panel/`, and baseline `bun test` green.

## 1. Domain requestReview / returnFromReview

- [x] 1.1 Write domain tests (red) in e.g. `tests/reviewHandoffDomain.test.ts`:
  - `requestReview` validation order: missing card → blank summary → not running → open-parent exact Review wording; success sets `reviewSummary`, omits `reviewReturnReason`, `columnId=review`, events `[card.review_requested, card.moved]` no cascade; re-request replaces summary and clears return reason.
  - `returnFromReview`: missing → blank reason → not review; destination `ready`/`todo` from current `openParentsOf`; parent opens/closes between request and return flips destination; omits `reviewSummary`, sets `reviewReturnReason`; assignee preserved; events `[card.review_returned, card.moved]`; no `blockRetryCount` (or similar) created/incremented.
  - Field lifecycle vs `moveCard`/`completeCard` per design matrix; input board/command objects not mutated; blank `nowIso` rejected after card/column checks (same style as peers); living `completeCard` open-parent gate still exact Done wording with no write; barrel exports; domain purity.
- [x] 1.2 Implement domain until domain tests + `bun run lint` green.

## 2. Store parse/serialize + cardEvents

- [x] 2.1 Store/event tests (red): `reviewSummary`/`reviewReturnReason` key order after `completionSummary` before `parentIds`; deserialize/serialize reject null/non-string/trim-empty with `Invalid task record`; unknown task keys stripped; new event kinds parse/serialize/`eventsForCard` with unknown-key strip + malformed reject; labels `Review requested: …` / `Returned for changes: …`.
- [x] 2.2 Implement store + `cardEvents.ts` until green + lint.

## 3. Service allowlist / wire / show

- [x] 3.1 Service tests (red): `APPLY_TYPES` length 16; wire shapes; rejection matrix (`nowIso` present, missing/non-string `id`/`summary`/`reason`, extra destination/input keys) → `Invalid apply wire` with writes=0 emits=0; blank text reaches domain message after well-typed wire; show optional top-level review fields omit when unset; apply success mutex + emit; Bearer 401 on all routes; missing doc 404 unchanged; sole writer = single write helper (no guest SoT `storage.set` for board/events on these paths).
- [x] 3.2 Implement `src/service/main.ts` → rebuild `service/main.js`; service tests + lint green.

## 4. Guest UI + boardReady handlers

- [x] 4.1 Panel/page tests (red): DOM order assignee → session → description → `section.card-review` → dependencies; buttons by column; `.card-review-summary`/`.card-review-return-reason` verbatim; prompts Confirm/Cancel (no apply)/blank/error keeps draft/in-flight disables Confirm/close detail clears prompt; Escape closes review prompt first; intercept only `running`→`review` drag/Move-to into request prompt; other sources plain move; handlers via apply wire without clocks; allowed-controls exclude `.card-review`; both surfaces; zero `saveBoard(`; after migrate no guest SoT `storage.get`/`set` for board/events on review commands.
- [x] 4.2 Implement `boardReady.ts` + `surfaceRenderer.ts` (+ CSS) until guest suites + lint green; rebuild `panel/*.js`.

## 5. Plugin tools

- [x] 5.1 Plugin tests (red): exactly 8 tool ids; no package imports; blank local reject for new tools (no HTTP); success apply; `kanban_move`→`review` names `kanban_request_review` (no apply); show lines after parents; discovery: missing `OPENCHAMBER_SERVICE_DATA_DIR` names env, missing/invalid `listen.json`, unreachable, invalid Bearer — error content, no write.
- [x] 5.2 Implement `src/plugin/index.ts` → `plugin/index.js`; plugin tests green.

## 6. Purity, format, full suite

- [x] 6.1 Confirm purity/allowed-controls/manifest assertions authored in 3.1/4.1/5.1 stay green after rebuild of panel/service/plugin bundles.
- [x] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Write `apply.md` (branch, no worktree, red→green log). Downstream: 13 owns run history / structured handoff fields; 14 owns block/unblock + retry counter that return never increments; do not overload `completionSummary`.
- [x] 7.3 Write `verify.md` with Purpose text for new/changed specs; tick checkboxes; `openspec validate kanban-12-review-handoff`.
- [x] 7.4 Stage explicit non-dotfile pathspecs under `src` `tests` `panel` `openspec/changes/kanban-12-review-handoff` (list files; never `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-12): review handoff request and return for changes`.

## 8. Phase D (master)

- [x] 8.1 `git checkout master`; `git merge --no-ff kanban-12-review-handoff -m "Merge branch 'kanban-12-review-handoff'"`.
- [x] 8.2 `openspec archive kanban-12-review-handoff --yes`; replace TBD Purpose in new main specs from verify.md.
- [x] 8.3 `git add openspec/specs openspec/changes` (never queue.md / .agents / .cursor / archive yaml / dev); commit `chore(kanban-12): sync specs and archive change`; `bun run check` green on master.
