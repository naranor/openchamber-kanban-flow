Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-16-live-board` and commits planning artifacts. Phase C = sections `0`–`7` on that branch (no git worktree). Phase D = section `8` on `master`. Commits: Phase B planning, `7.4` feat, `8.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`; preference keys `kanban-flow.selected-board-slug` and `kanban-flow.unread-cursors` are UI-only (never board/events SoT).
- Do **not** re-own `kanban-flow.board-changed` document reload; only post-reload session resync + panel badge recompute.
- `startSession` / `openSession` / `listSessions` / `onSessions` only in `src/host/sessions.ts`; `boardReady` imports session helpers from `../host/sessions.ts` (never `../host/index.ts`); style-ban tests updated accordingly.
- No new capabilities; no auto-done on session end; no unapproved limits/defaults/lint silence/`--no-verify`/push/PR/worktree/dotfile staging.

## B. Phase B (planning commit)

- [ ] B.1 On integration branch (`master`), confirm `bun test` green and only expected foreign dirty files (per dirty-file rule).
- [ ] B.2 `git checkout -b kanban-16-live-board`.
- [ ] B.3 Stage explicit pathspecs under `openspec/changes/kanban-16-live-board/` only (never `.openspec.yaml` unless already tracked policy says no — never stage it); commit why these specs exist (planning commit).

## 0. Pre-flight

- [ ] 0.1 Confirm HEAD is branch `kanban-16-live-board` (created in Phase B; no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Event `seq` domain + store + openCatalog upgrade

- [ ] 1.1 Write tests (red) for contiguous `seq` on every `BoardEvent` (card + lifecycle), shared append assign helper (apply + catalog + migrate create), guest deserialize reject missing/non-integer/non-positive/duplicate/non-contiguous seq with living malformed-event text, timeline ignores seq, service `openCatalog` upgrade-on-read one write and exactly one `kanban-flow.board-changed` emit with body `{ at: <ISO> }`, migrate then document returns upgraded seq, idempotent when already contiguous (no write whose sole purpose is seq renumbering; no seq-only emit).
- [ ] 1.2 Implement domain/store/service seq until those tests + lint green; rebuild `service/main.js`.

## 2. Host sessions subscribe helper, style bans, and surface deps

- [ ] 2.1 Write tests (red): subscribe helper one-shot `listSessions` then `onSessions` + unsubscribe; style scans allow `startSession`, `openSession`, `listSessions`, and `onSessions` only in `src/host/sessions.ts` and forbid all four elsewhere under `src/**`; still ban `listProjects`/`listWorktrees` everywhere in `src/`; update `tests/sessionStartStyles.test.ts`, `tests/assigneeStyles.test.ts`, `tests/boardPersistenceSource.test.ts`, `tests/cardDependenciesSource.test.ts`, `tests/boardFiltersSource.test.ts` so each forbids `onSessions` outside `sessions.ts`; source scan that `boardReady.ts` will import session helpers from `../host/sessions.ts` only (never `../host/index.ts`).
- [ ] 2.2 Implement helper in `src/host/sessions.ts` and update those style-ban tests until green.
- [ ] 2.3 Write tests (red): `createBoardReady` requires `BoardReadyDeps { surface: 'panel' | 'page' }`; `src/panel.ts` passes `{ surface: 'panel' }`; `src/page.ts` passes `{ surface: 'page' }`; page path never `setBadge` / never touches `kanban-flow.unread-cursors`.
- [ ] 2.4 Implement required `BoardReadyDeps` and entrypoint wiring; update **all** `createBoardReady` call sites in `tests/**` and `tests/support/**` to pass `{ surface: 'panel' | 'page' }` (do not pass `counterDeps()` as the second arg); until green.

## 3. Panel badge + unread cursors

- [ ] 3.1 Write tests (red; assume `surface` from §2.4): unread predicate (`card.moved` to done/blocked with `seq > cursor`, cascade counts, triage/`card.blocked` alone do not); panel-only `await host.setBadge(n|null)`; once-per-mount clear protocol; board-switch does not clear; clear never writes `kanban-flow.selected-board-slug` (preference + painted board unchanged); own apply advances cursor then full active-board document fetch for badge; foreign recompute without advance; page never badge/cursors; active boards only; clear skips 404 only when message is living `Board not found: <slug>`, aborts on HTTP 500 / other failures with flag false; controller dispose/new mount/host identity reset `unreadClearedThisMount`; harness mocks for `setBadge` + multi-document fetch. Note (doc-only): badge freshness requires panel guest mount.
- [ ] 3.2 Implement unread helpers + panel wiring in `boardReady` until green.

## 4. Live session projections on running cards

- [ ] 4.1 Write tests (red): on first settled ready for `p1`, `listSessions`/`onSessions` run **before** any `board-changed`; also resync after `board-changed`; project set derived **only** from the **selected** board’s `running` cards with non-blank assignee fields (badge multi-document fetches MUST NOT subscribe extra projects); when no selected-board running card remains on `p1`, unsubscribe that project; match session/project; loading/unavailable/activity/outcome on running tile + running detail; `outcome === null` omits outcome label; loading/unavailable never synthesize idle/completed; non-running static; `onSessions` delivery with `outcome: 'completed'` never calls `applyAndSave`/`applyBoardCommand` (spy) and does not change column; tear-down on host/clear; after `renderError` → Retry → `ready`, old listeners are gone and subscriptions rebuild for current running cards.
- [ ] 4.2 Implement registry + `SurfaceRenderer` projections until green; rebuild `panel/*.js`.

## 5. Live refresh preservation hooks

- [ ] 5.1 Write tests (red): foreign `board-changed` triggers exactly one pre-existing selected-document reload (load token/`current` guard), repaints columns on panel and page without a second fetch owner or full-frame navigation; post-load order MUST be paint selected document → session registry resync → panel clear (if `!unreadClearedThisMount`) → badge recompute (panel; after clear or when clear already done / after failed clear leave last badge); after reload, `BoardState` filter fields match document `filters`; `filterGeneration` unchanged; `section.board-filters` not disposed solely for that reload; with `searchDraft: 'ab'` and saved search ≠ draft, input shows `ab` while columns reflect document saved search; eligible detail kept; ineligible move/review/complete/block overlays dropped per existing `paint()` column guards.
- [ ] 5.2 Wire post-reload hooks in that order without changing reload ownership until green.

## 6. Purity, format, full suite

- [ ] 6.1 Re-run purity/source suites: domain purity; zero `saveBoard(`; `boardReady` session import path (`../host/sessions.ts` only); create/apply wire omits guest `id`/`nowIso`; no guest `randomUUID`/`toISOString` on board-mutation paths; `package.json` capabilities still `['sessions', 'prompt']` with service/plugin contributes unchanged; style bans in the five files listed in §2.1; seq present on serialized events; assert **change** delta `openspec/changes/kanban-16-live-board/specs/board-service/spec.md` has push wording and no “session live-status polling”.
- [ ] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [ ] 7.1 `bun run check` exit 0 on the feature branch.
- [ ] 7.2 Finalize `apply.md` red→green log. Downstream notes: 17 triage; 18 dispatcher; 19 prune MUST renumber seq `1..n`; do not re-own reload.
- [ ] 7.3 Write `verify.md` with Purpose text covering `live-board` plus modified deltas (`board-persistence`, `board-service`, `board-columns`, `session-start`, `board-filters`, `multi-board`, `card-creation`); tick checkboxes; `openspec validate kanban-16-live-board`.
- [ ] 7.4 Confirm `panel/*.js` and `service/main.js` rebuilt; stage **explicit file pathspecs only** under `src` `tests` `panel` `openspec/changes/kanban-16-live-board` (never directory-wide `openspec/changes`, never `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; verify `git diff --cached --name-only` has no foreign/dotfiles; commit `feat(kanban-16): live session status and unread panel badges`.

## 8. Phase D (master)

- [ ] 8.1 `git checkout master`; `git merge --no-ff kanban-16-live-board -m "Merge branch 'kanban-16-live-board'"`.
- [ ] 8.2 `openspec archive kanban-16-live-board --yes`; replace TBD Purpose in new main specs from verify.md; assert living `openspec/specs/board-service/spec.md` no longer contains “session live-status polling”.
- [ ] 8.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never queue.md / `.agents/**` / `.cursor/**` / archive yaml / `test-out.xml` / `dev/**`); verify cached names; commit `chore(kanban-16): sync specs and archive change`; `bun run check` green on master.
