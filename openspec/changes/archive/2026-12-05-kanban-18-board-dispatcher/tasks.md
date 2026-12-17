Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-18-board-dispatcher` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`. Commits: Phase B planning, `6.4` feat, `7.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`/`id`; required `boardSlug`.
- Guest `startSession` only in `src/host/sessions.ts`; service `sessions.start` only under `src/service/**`.
- No invented numeric defaults/cron; unset board caps/TTL/failure = that aspect off; park destination follows slice-14 `blockCard` (`blocked` or `triage`), not queue §18 literal blocked-only; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- Do not re-own live `board-changed` reload.

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm only expected foreign dirty files (per dirty-file rule).
- [x] B.2 `git checkout -b kanban-18-board-dispatcher`.
- [x] B.3 Stage explicit pathspecs under `openspec/changes/kanban-18-board-dispatcher/` only (never stage `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-18-board-dispatcher` (created in Phase B; no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain fields, commands, pick helpers

- [x] 1.1 Write tests (red) in `tests/dispatcherDomain.test.ts` (+ store/timeline as needed): serialize/deserialize dispatcher board/card fields (reject non-positive / invalid `scheduledAtIso`); `setBoardDispatcherSettings` / `setCardSchedule` / `releaseStaleDispatchClaim`; events + timeline labels; stale with open attempt (`abandoned` no summary, omit session); stale without open attempt (moved only, no synthetic run); `startCardSession` clears `dispatchFailureCount` and opens run attempt; assignee set/clear preserves schedule/failure count; raw `moveCard` running→ready preserves session id; pick from unfiltered `board.tasks` via `compareCards` (never filter helpers); open parents; schedule; caps including per-project-only → zero claims; lowering caps does not stop running; BoardCommand primitives count 25.
- [x] 1.2 Implement domain/store until green.

## 2. Service session adapter, APPLY_TYPES, tick, pass loop

- [x] 2.1 Write tests (red) in `tests/serviceDispatcher.test.ts` (+ update `tests/service.test.ts`): `sessionControl` in manifest; APPLY_TYPES length 27; wire settings/schedule (extra keys 400); tick auth/slug/archived; tick no-mutation → no emit; claim pass only when global cap set (per-project-only → zero claims); order; GUEST_ATTACH_* + missing project preflight; sessions.start outside mutex; race skip without increment + orphan log; apply-after-start failure increments + orphan error; failure park including same-reason triage; 429 failure; coalesce upgrades stale-only→claim+stale; stale-only after heartbeat (no claim); successful claim opens run attempt; wake after create-ready (not create into non-ready), assignee on ready, priority-changing updateCard on ready (not no-op update), move/cascade, start, complete, block/unblock, link/unlink, requestReview/returnFromReview, settings, schedule, triage composites, restoreBoard; comment-only → no wake; multi-board claim isolation by slug; show JSON schedule/failure; purity: guest sessions only in `sessions.ts`, service `sessions.start` only under `src/service/**`; no `schedule` contribute.
- [x] 2.2 Implement `src/service/**` (hostSessions, dispatcher pass, tick, wakes) + rebuild `service/main.js` until green.

## 3. Guest UI settings + schedule

- [x] 3.1 Write tests (red) on panel and page: `section.board-dispatcher-settings` after auto-decompose; save/`dispatcherSettingsBusy`/disabled/error; global-cap-required copy; card schedule via `setCardSchedule` + `scheduleBusy` in `holdsDrafts`; live reload preserves both busy flags; guest Start clears `dispatchFailureCount`; claim emit reloads open surface; button inventory/CSS.
- [x] 3.2 Implement UI/`boardReady`/CSS until green; rebuild `panel/*.js`.

## 4. Plugin show lines

- [x] 4.1 Write tests (red): twelve tools unchanged; show schedule/failure lines when set; omit when absent; heartbeat board deep-equal.
- [x] 4.2 Implement plugin show formatting + rebuild `plugin/index.js` until green.

## 5. Purity, format, full suite

- [x] 5.1 `bun test` on purity/source suites including `tests/boardPersistenceSource.test.ts`, `tests/assigneeStyles.test.ts`, and any new dispatcher source tests: zero `saveBoard(`; guest sessions only in `sessions.ts`; service `sessions.start` only under `src/service/`; capabilities `['sessions','prompt','model']` + `sessionControl: {}`.
- [x] 5.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 6. Apply / verify / Phase C commit

- [x] 6.1 `bun run check` exit 0 on the feature branch.
- [x] 6.2 Finalize `apply.md` red→green log. Downstream: 19 bulk; 20 attachments; 23 runtime pin on next start (dispatcher too); park follows block-unblock not queue blocked-only; recommend user-approved `service.schedule` cron for idle wakes.
- [x] 6.3 Write `verify.md` Purpose covering `board-dispatcher` plus modified: `board-service`, `board-persistence`, `session-start`, `run-history`, `block-unblock`, `agent-board-tools`, `board-columns`, `board-filters`, `multi-board`, `live-board`, `card-assignee`, `card-editing`, `card-move`, `card-creation`; tick checkboxes; `openspec validate kanban-18-board-dispatcher`.
- [x] 6.4 `bun run build`; confirm `panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js` updated; stage **explicit pathspecs only** under `src` `tests` `panel` `openspec/changes/kanban-18-board-dispatcher` plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-18): board dispatcher claim and claim TTL`.

## 7. Phase D (master)

- [x] 7.1 `git checkout master`; `git merge --no-ff kanban-18-board-dispatcher -m "Merge branch 'kanban-18-board-dispatcher'"`.
- [x] 7.2 `openspec archive kanban-18-board-dispatcher --yes`; replace TBD Purpose in new main specs from verify.md.
- [x] 7.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files); commit `chore(kanban-18): sync specs and archive change`; `bun run check` green on master.
