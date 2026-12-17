Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Confirmation-only: `6.1` may tick when green if living tests already cover the listed regressions without a new red. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-24-goal-loop` and commits planning artifacts. Phase C = sections `0`–`7` on that branch (no git worktree). Phase D = section `8` on `master`. Commits: Phase B planning, `7.4` feat, `8.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule (user-approved for this SFF run): ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports. Domain stores opaque lowercase hex hash strings; hashing lives in service/guest adapters (`src/service/sha256.ts` and/or guest helper).
- Guests via `host.serviceRequest` + `boardSlug`; sole writer = service; `sessions.send` / `sessions.lastReply` only in `src/service/**`.
- Judge LLM = guest `generateText` only; locked templates in `src/domain/goalLoop.ts` (prompt builders) + guest wiring in `src/ui/goalLoop.ts`; no `maxOutputTokens`.
- Preserve `tenant` + pin on all goal mutations; leave-`running` / new start omit runtime fields while preserving `goal`/`goalMoveLimit`; clearing goal omits all goal_*.
- Numeric move-limit budget; optimistic hash under mutex before continue send; continue-failure persistence service-internal (not APPLY_TYPES).
- No invented default `goalMoveLimit`; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.

Exact strings (tests MUST match verbatim):
- `Goal judge match required`
- `Goal move limit requires goal`
- `Goal move limit must be an integer >= 1`
- `Use retryGoalContinue`
- `Invalid apply wire`
- `Invalid task record: malformed fields`
- Living open-parent / session-start messages unchanged in wording

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm dirty set is only the foreign allowlist above plus this change’s planning files under `openspec/changes/kanban-24-goal-loop/` (no unexpected `src/`/`tests/`/`panel/`).
- [x] B.2 `git checkout -b kanban-24-goal-loop`.
- [x] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-24-goal-loop/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-24-goal-loop` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain goal fields + gates + apply commands

- [x] 1.1 Write tests (red) in `tests/goalLoopDomain.test.ts`: optional goal fields after pin; `updateCard` goal/limit rules + exact errors; clear goal omits all goal_* including limit/count/status/hashes (preserve tenant/pin); `createCard` optional goal (absent→omit, no inherit, same validate); match gate on complete/requestReview/move done|review → `Goal judge match required`; match→complete allowed; match→requestReview moves to `review` and omits runtime (preserves goal/limit); `recordGoalJudgePending` sets pending + `card.goal_judge_pending`; `clearGoalJudgePending` omits pending status; `applyGoalJudge` preconditions; duplicate hash no-op; continue-failed hash → `Use retryGoalContinue`; increment-first budget `limit=1` and `limit=3`; absent limit allows unlimited continue (pure state, no send); unreachable/limit-block → `needs_input` + reason; leave-`running` / `startCardSession` omit runtime while preserving goal/limit; preserve goal on move/link/assignee/block; `CardUpdatedField` includes goal keys; domain purity.
- [x] 1.2 Implement `src/domain/goalLoop.ts`, `board.ts`, `events.ts`, barrel until green.

## 2. Store round-trip

- [x] 2.1 Write tests (red) in `tests/goalLoopStore.test.ts`: serialize keys after pin including goal fields + continue-failed hash; malformed reject `Invalid task record: malformed fields`; event kinds payloads (`cardId`/`verdict`/`reason`/`replyHash` as specified).
- [x] 2.2 Implement `src/store/boardRepository.ts` until green.

## 3. Service last-reply + apply + send + wake + enable stamp

- [x] 3.1 Write tests (red) in `tests/goalLoopService.test.ts` (extend service-host doubles for `lastReply`/`send`): `APPLY_TYPES` length 34 with four new types; continue-failure persistence service-internal not in APPLY_TYPES; `POST /v1/session/last-reply` auth/body/running gate; `applyGoalJudge` continue under mutex sets optimistic hash then `sessions.send` with locked continue prompt; continue-failed path; dual-surface no double increment/send; `retryGoalContinue` no increment; wake matrix (block → claim+stale; others none); enable-goal-on-running stamps via `sessions.lastReply` (empty/failure keep goal omit hash); create-wire goal + keyed replay ignores goal; service never writes pending from unread alone; show JSON goal fields; `Invalid apply wire`; `sessionControl.content` in manifest; no model in service.
- [x] 3.2 Implement `src/service/app.ts`, `hostSessions.ts` (`lastReply`/`send`), `dispatcher.ts` wake carve-outs, `src/service/sha256.ts`, `package.json` sessionControl; rebuild `service/main.js` until green.

## 4. Plugin

- [x] 4.1 Write tests (red) in `tests/goalLoopPlugin.test.ts`: `kanban_show` goal lines; `kanban_create` optional goal keys; complete/request_review/move done|review surface `Goal judge match required`; plugin never calls a model.
- [x] 4.2 Implement `src/plugin/index.ts` until green; rebuild `plugin/index.js`.

## 5. Guest judge path + UI

- [x] 5.1 Write tests (red) in `tests/goalLoopGuest.test.ts` (+ UI/cardEvents coverage): detail goal checkbox + move limit on both surfaces for every card status; create form title-only; timeline labels for goal judged/pending/continue-failed; idle/mount catch-up: last-reply → if continue-failed hash match then `retryGoalContinue` only else pending-before-generate then `applyGoalJudge`; `generateText` system/prompt match locked templates from `src/domain/goalLoop.ts`; omit `maxOutputTokens`; match suppresses judge; heartbeat ≠ judge; no assigneeSessionId → no judge; empty/null reply → no pending/no generate; empty while pending+running leaves pending; HostRequestError/parse leaves pending; pending clear via `clearGoalJudgePending` when not (`running` AND `assigneeSessionId`); selection abandon no late apply; purity still only `generate.ts` for host.generate.
- [x] 5.2 Implement `src/ui/goalLoop.ts`, `surfaceRenderer.ts`, `boardReady.ts`, `cardEvents.ts` until green; rebuild `panel/main.js` and `panel/page.js`.

## 6. Cross-cutting + format

- [x] 6.1 Write/adjust tests (red or confirm green): triage preserve goal; attachments preserve goal; bulk survivor keeps goal; bulk done/review without match → per-card `Goal judge match required`; multi-board slug scope; live-board session end still no auto-done; columns inventory unchanged; dispatcher continue ≠ start; Cap↓ does not stop running goal session (`tests/serviceDispatcher.test.ts` or living dispatcher suite); goal cards still subject to stale TTL; living open-parent / session-start message strings unchanged.
- [x] 6.2 Four separate Shell calls: `bun test`; then `bun run format`; then `bun run typecheck`; then `bun run lint` — all green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Finalize `apply.md` red→green log. Downstream notes: 25 swarm / 26 PR contract preserve goal fields; recommend optional user-approved move-limit UX caps — not installed.
- [x] 7.3 Write `verify.md` Purpose covering `goal-loop` + modified capabilities; tick checkboxes; `openspec validate kanban-24-goal-loop`.
- [x] 7.4 `bun run build`; stage **explicit file pathspecs only** under `src` `tests` `panel` (if touched) and planning/apply/verify under `openspec/changes/kanban-24-goal-loop` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-24): card goal loop with open-board judge`.

## 8. Phase D (master)

- [x] 8.1 Two Shell calls, no semicolon: first `git checkout master`. Then `git merge --no-ff kanban-24-goal-loop -m "Merge branch 'kanban-24-goal-loop'"`.
- [x] 8.2 `openspec archive kanban-24-goal-loop --yes`; replace TBD Purpose in synced specs with Purpose from `verify.md`; confirm living specs reflect goal-loop.
- [x] 8.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-24): sync specs and archive change`; `bun run check` green on master.
