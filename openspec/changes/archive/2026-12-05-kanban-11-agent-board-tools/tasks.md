Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md`. Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md`.

Phases: Phase C = sections `0`–`7` on branch `kanban-11-agent-board-tools` (no git worktree). Phase D = section `8` on `master`.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage `openspec/goals/hermes-kanban-board/queue.md`, `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity (comments included):
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no `randomUUID`/`toISOString`; direct imports from `../host/projects.ts` and `../host/sessions.ts` (never `../host/index.ts`).
- `surfaceRenderer.ts` / `cardDependencies.ts` / `cardEvents.ts` / `formatTime.ts`: keep banned-regex and `focus(` contracts from slices 8–10.
- Service: exactly one document write helper; mutating routes behind one mutex; Bearer on **all** routes including health; bind `127.0.0.1`; no live `GUEST_STORAGE_VALUE_BYTES`.
- Plugin: self-contained, no package imports; discovery via `OPENCHAMBER_SERVICE_DATA_DIR` + `listen.json`.
- No unapproved limits, no implicit defaults, no lint silencing, no `--no-verify`, no push/PR/worktree.

## 0. Pre-flight

- [x] 0.1 On branch `kanban-11-agent-board-tools` (no worktree), confirm committed planning artifacts, clean unexpected dirty paths under `src/`/`tests/`/`panel/`, and baseline `bun test` green.

## 1. Domain: authorKind, completionSummary, agent commands

- [x] 1.1 Write/extend domain tests (red):
  - `CommentAuthorKind = 'human'|'agent'`; `addAgentComment` precedence `Comment author is required` → `Comment text is required` → `Card not found`; does not change `updatedAtIso`/`columnId`; no invented author.
  - Human `addComment` / `card.commented` **omits** `authorKind` on new writes; agent sets `authorKind: 'agent'`.
  - `completeCard` domain returns board only (no journal writes); re-complete succeeds (MUST NOT throw `Card already in column: done`); blank summary → `Completion summary is required`; open-parent exact `Cannot move card to Done while…`; cascades like `moveCard` to done; verbatim summary (trim only emptiness); re-complete replaces summary.
  - `applyBoardCommand` for `completeCard` emits `[card.completed, primary moved, …cascades]`; for `heartbeatCard` emits only `card.heartbeat`.
  - `heartbeatCard` domain: deep-equal BoardState fields (no journal writes); blank `nowIso` → `Timestamp is required` after domain card check.
  - `moveCard` clear/preserve `completionSummary` (omit when leaving `{done,archived}`; preserve within); no claim/lease fields.
  - Barrel exports + domain purity.
- [x] 1.2 Implement domain until domain tests + `bun run lint` green.

## 2. Store parsers/serializers

- [x] 2.1 Store tests (red): `completionSummary` key order after `assigneeSessionId` before `parentIds`; absent `authorKind` → coerce `human`; `card.completed`/`card.heartbeat`/agent commented; human serialize omits event `authorKind`; shared pure helpers without HostClient; no live 64 KiB on service path helpers.
- [x] 2.2 Implement store (+ extract shared pure helpers) until store+domain + lint green.

## 3. Host service

- [x] 3.1 Service tests (red):
  - Bearer 401 on health **and** document/apply/migrate; `listen.json`; bind `127.0.0.1`; no live 64 KiB reject.
  - Document 404/200; show JSON + parent `completionSummary` include/omit matrix; missing card 404.
  - Migrate: both empty; `events: null|[]` with board omitted → empty create; board present + events omitted → 400 unless guest sends `events: []`; concurrent exclusive create (one emit, second no-op); emit only on create.
  - Apply missing-doc 404 exact `Board document is missing; open the board once to migrate`; wire allowlist 14 types; `nowIso` anywhere → 400; `id` on `createCard` → 400; `startCardSession` requires `id`/`projectId`/`sessionId` (no `nowIso`); unknown type → 400; response `{ board, events }`; human `moveCard`→`done` without summary succeeds; mutex; emit topic `kanban-flow.board-changed` with `{ at: nowIso }` on apply success and migrate create only; listen via `OPENCHAMBER_SERVICE_PORT`/`TOKEN`; single write helper; exclusive `wx` create.
- [x] 3.2 Implement `src/service/main.ts` → `service/main.js`; verify `scripts/build.ts` already optional-builds it (edit only if needed; stage `scripts/build.ts` in 7.4 if changed); service tests + lint green.

## 4. Guest boardReady + live reload

- [x] 4.0 Update `tests/support/*` harness only for `serviceRequest`/`onServiceEvent`/`serviceStatus` (do not yet flip purity/manifest contributes — that lands with 4.2/6.1).
- [x] 4.1 Guest/command tests (red) — restate every living scenario that asserted guest `saveBoard`/two-key SoT/guest clocks across boardPersistence*, create*, edit*, move*, comment*, assignee*, deps*, filters*, sessionStart*:
  - Migrate only on GET **404** (non-404 document errors → error/Retry, no migrate, no SoT storage); board present + events key missing → POST `{ board, events: [] }`; migrate fail → renderError + Retry; after document exists zero storage SoT reads/writes (incl. session Phase1/open).
  - applyAndSave POST apply parsing `{ board, events }`; create wire omits `id`/`nowIso`; remove unused `BoardReadyDeps` newId/nowIso from panel/page if lint-clean.
  - Session Phase3 wire `{ type:'startCardSession', input:{ id, projectId, sessionId } }` (no `nowIso`) + orphan-session error wrap on apply fail after host session created.
  - onServiceEvent topic `kanban-flow.board-changed` reload; setUserLabel/filters/deps/assignee/create/edit/move/comment through service.
  - Human move→done without summary still works; cardEvents labels `Completed: <summary>` / `Heartbeat`; purity/`focus(` unchanged.
- [x] 4.2 Implement guest client + `boardReady.ts` + `cardEvents.ts` until guest suites + lint green.

## 5. OpenCode plugin

- [x] 5.1 Plugin tests (red): export id `kanban-flow` + exact tool ids `kanban_create|kanban_show|kanban_comment|kanban_move|kanban_complete|kanban_heartbeat`; self-contained (no package imports); missing `OPENCHAMBER_SERVICE_DATA_DIR` content names env; listen/Bearer/unreachable failures; create blank/unknown/success for all eight `ColumnId`s (content names id); show parent summary rules; comment blank author/text; move→done names `kanban_complete` (no apply); blocked|archived → slice 14 (no apply); complete blank/open-parent/re-complete; heartbeat; apply-missing-doc surfaces locked 404 text.
- [x] 5.2 Implement `src/plugin/index.ts` + `plugin/package.json` → `plugin/index.js`; plugin tests green.

## 6. Manifest, bundles, purity

- [x] 6.1 Update `package.json` contributes (`service.entry: service/main.js`, `runtime: host`, `keepRunning: true`, `opencodePlugin: plugin`, no unused provides/sockets/exec/surface/schedule; capabilities stay `['sessions','prompt']`); flip purity to zero `saveBoard(`; rebuild panel/service/plugin; update named purity/allowed-controls/manifest tests.
- [x] 6.2 Full `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Write `apply.md` (branch, no worktree, red→green log). Downstream notes MUST include: 12/13 do not overload `completionSummary`; 14 owns block/unblock tools; 16 must not re-own board reload (badges + session status only); 18 derives claim TTL from last `card.heartbeat` (no lease fields here); 15/20 keep `board-document.json` at data-dir root.
- [x] 7.3 Write `verify.md` with Purpose text for new specs; tick checkboxes; `openspec validate kanban-11-agent-board-tools` (long-text warnings OK).
- [x] 7.4 Stage explicit pathspecs `src tests panel openspec/changes/kanban-11-agent-board-tools` plus `package.json` / `service` / `plugin` / `scripts/build.ts` only if changed; commit `feat(kanban-11): host service sole writer and agent board tools`.

## 8. Phase D (master)

- [x] 8.1 `git checkout master`; `git merge --no-ff kanban-11-agent-board-tools -m "Merge branch 'kanban-11-agent-board-tools'"`.
- [x] 8.2 `openspec archive kanban-11-agent-board-tools --yes`; replace TBD Purpose in new main specs from verify.md; check merged modified specs.
- [x] 8.3 `git add openspec/specs openspec/changes` (never queue.md / .agents / .cursor / archive yaml / dev); commit `chore(kanban-11): sync specs and archive change`; `bun run check` green on master.
