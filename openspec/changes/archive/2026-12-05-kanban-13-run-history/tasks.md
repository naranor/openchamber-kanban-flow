Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md`. Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md`.

Phases: Phase C = sections `0`–`7` on branch `kanban-13-run-history` (no git worktree). Phase D = section `8` on `master`.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage `openspec/goals/hermes-kanban-board/queue.md`, `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity (comments included):
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`.
- `surfaceRenderer.ts` / `cardDependencies.ts` / `cardEvents.ts` / `formatTime.ts`: keep banned-regex and `focus(` contracts; exclude `.card-runs` and `.card-complete-prompt` from base allowed-controls like session/review/deps.
- Service: exactly one document write helper; mutex; Bearer on all routes; `APPLY_TYPES` length **16**.
- Plugin: self-contained; tool count **8**; discovery unchanged; local non-object handoff reject before HTTP.
- Never overload `completionSummary` / review fields; never invent/increment `blockRetryCount`; no unapproved limits/defaults/lint silence/`--no-verify`/push/PR/worktree.

## 0. Pre-flight

- [x] 0.1 On branch `kanban-13-run-history` (no worktree): unexpected dirty paths under `src/`/`tests/`/`panel/` absent; change dir present; baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain run attempts / complete handoff / restart

- [x] 1.1 Write/extend domain tests (red) in `tests/runHistoryDomain.test.ts` plus extend `tests/boardPersistenceDomain.test.ts`, `tests/reviewHandoffDomain.test.ts`, `tests/sessionStartDomain.test.ts` as needed:
  - Invariants: open must be last; handoff only on completed; closed requires outcome; `{}` handoff stored; absent handoff clears on patch.
  - `startCardSession` appends open attempt; plain `moveCard` into `running` does not; `applyBoardCommand` order `[session_started, run_started, moved]`.
  - Leave-running: `blocked`/`abandoned`; leave without open → no synthetic row / no throw; `applyBoardCommand` `[run_ended?, moved, …cascades]`.
  - Raw `moveCard` `running`→`done` with open attempt → `abandoned`, no `completionSummary`.
  - `requestReview` closes as `abandoned` with review summary; without open → `[review_requested, moved]` only.
  - `completeCard`: close open / patch last completed / append after abandoned; open-parent Done gate + cascades; `handoff` present/absent/`{}`; events `[completed, run_ended?, moved, cascades]`; re-complete patch without `run_ended`.
  - Restart: open attempt → `Card already has an open run attempt`; undefined/`runAttempts` absent + prior session → start OK; never `Card already has session`.
  - Unassign while open rejects; clear without open preserves closed `runAttempts`; preserve `runAttempts` on link/unlink/returnFromReview/setAssignee/update/heartbeat/filters/comments.
  - `buildSessionStartPrompt`: last completed any parent column; `completionSummary` fallback only done/archived; todo+summary-no-attempt → no Parent run block.
  - Barrel exports; domain purity; existing reviewHandoffDomain suites still pass.
- [x] 1.2 Implement domain + events until domain tests + `bun run lint` green.

## 2. Store parse/serialize + cardEvents

- [x] 2.1 Store/event tests (red): `runAttempts` key order after `reviewReturnReason` before `parentIds`; reject malformed attempts; `card.run_ended` with `handoff` key → `Invalid event record: malformed fields`; labels `Run started` / `Run ended (…): summary`; `eventsForCard` includes run kinds.
- [x] 2.2 Implement store + `cardEvents.ts` until green + lint.

## 3. Service allowlist / wire / show

- [x] 3.1 Service tests (red): `APPLY_TYPES` length 16; `completeCard` wire `{ id, summary, handoff? }`; non-object handoff → `Invalid apply wire` writes=0; successful handoff object → 200 + emit; show matrix: `runAttempts`, parent `lastCompletedRun` (completed any column; completionSummary fallback done/archived only; omit when neither; no top-level card handoff); living `reviewSummary`/`reviewReturnReason` still omit-when-unset; mutex/Bearer/404 unchanged.
- [x] 3.2 Implement `src/service/main.ts` → rebuild `service/main.js`; service tests + lint green.

## 4. Plugin tools (before UI)

- [x] 4.1 Plugin tests (red): exactly 8 tool ids; `kanban_complete` blank summary + non-object handoff local reject; `{}` handoff stored; open-parent Done wording; show formats runs + parent lastCompletedRun matrix; re-complete without `run_ended` when patching; discovery failures unchanged.
- [x] 4.2 Implement `src/plugin/index.ts` → `plugin/index.js`; plugin tests green.

## 5. Guest UI + boardReady handlers

- [x] 5.1 Panel/page tests (red): mount order review → `section.card-runs` → deps; runs list oldest→newest with outcome/times/summary/handoff JSON; edit mode omits runs; complete prompt classes/assembly (omit `handoff` key when all three fields blank); drag **and** Move-to any→`done` bypasses move confirm → `onCompleteCard`; `blocked`/`archived` still move confirm; cancel/blank/error/in-flight; `holdsDrafts` includes `completePrompt` (blocks card switch); Escape+Close+Edit clear/keep rules per card-editing; ready+prior-session note `Prior session is kept; Start opens a new run` and Start enabled (not on running-only); Unassign disabled when `cardHasOpenRunAttempt` + exact error; timeline shows run labels; fat parent handoff oversize → Phase 1 reject, no `startSession`, no new open attempt; CSS contract for `.card-runs` / `.card-complete-prompt`; allowed-controls exclude `.card-runs` and `.card-complete-prompt`; both surfaces; zero `saveBoard(`.
- [x] 5.2 Implement `boardReady.ts` + `surfaceRenderer.ts` (+ CSS) until guest suites + lint green; rebuild `panel/*.js` after plugin green.

## 6. Purity, format, full suite

- [x] 6.1 Re-run purity/source/style suites covering domain purity, zero `saveBoard(`, allowed-controls exclusions for `.card-runs`/`.card-complete-prompt`, and new CSS contracts; exit 0.
- [x] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Write `apply.md` (branch, no worktree, red→green log). Downstream: 14 typed block + blocked summary; 18 stale→`abandoned`; 19 bulk same-summary reject (no batch API in 13); do not overload `completionSummary`.
- [x] 7.3 Write `verify.md` with Purpose text for new/changed specs (include bulk-rule note for 19); tick checkboxes; `openspec validate kanban-13-run-history`.
- [x] 7.4 Stage explicit non-dotfile pathspecs under `src` `tests` `panel` `openspec/changes/kanban-13-run-history` (never `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-13): run attempt history and completion handoff`.

## 8. Phase D (master)

- [ ] 8.1 `git checkout master`; `git merge --no-ff kanban-13-run-history -m "Merge branch 'kanban-13-run-history'"`.
- [ ] 8.2 `openspec archive kanban-13-run-history --yes`; replace TBD Purpose in new main specs from verify.md.
- [ ] 8.3 `git add openspec/specs openspec/changes` (never queue.md / .agents / .cursor / archive yaml / dev); commit `chore(kanban-13): sync specs and archive change`; `bun run check` green on master.