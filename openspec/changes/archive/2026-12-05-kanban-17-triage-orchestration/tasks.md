Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-17-triage-orchestration` and commits planning artifacts. Phase C = sections `0`–`7` on that branch (no git worktree). Phase D = section `8` on `master`. Commits: Phase B planning, `7.4` feat, `8.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`/`id`; required `boardSlug`.
- `host.generate` only via `src/host/generate.ts`; service/plugin never call a model.
- Capabilities become `['sessions', 'prompt', 'model']`; no unapproved limits/defaults/lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- Contiguous `BoardEvent.seq` preserved through `applyBoardCommandChain`.

## B. Phase B (planning commit)

- [ ] B.1 On integration branch (`master`), confirm `bun test` green and only expected foreign dirty files (per dirty-file rule).
- [ ] B.2 `git checkout -b kanban-17-triage-orchestration`.
- [ ] B.3 Stage explicit pathspecs under `openspec/changes/kanban-17-triage-orchestration/` only (never stage `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-17-triage-orchestration` (created in Phase B; no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain chain, triage primitives, board fields

- [x] 1.1 Write tests (red) for `applyBoardCommandChain` (empty rejects; seq contiguous across multi-command); `setTriageDecomposedMarker` / preserve marker; `recordTriageSpecified` / `recordTriageDecomposed` board-unchanged events; `setBoardAutoDecompose` set/omit `autoDecompose?: true` (reject `false`); serialize/deserialize marker + autoDecompose; `eventsForCard` includes triage card events and excludes `board.auto_decompose_set`.
- [x] 1.2 Implement domain/store until those tests green.

## 2. Service composite expand + APPLY_TYPES

- [x] 2.1 Write tests (red): APPLY_TYPES length 25; `specifyTriageCard` expand update→move→record with priorityText (empty description allowed; blank title → `Card title is required`); not-in-triage → `Card is not in triage: <id>`; `decomposeTriageCard` specify-shaped; decompose-with-children order (create, optional description updateCard, assignee, links including `parentChildIndex`, marker, move, record); validation (empty children, foreign parentCardId, every child linked to cardId, mid-chain failure leaves document unchanged, exactly one write+emit on success); idempotent marker no-op **before** triage check (any column) → `notice: 'triage_children_already_created'`, no write, no emit, no parent move; show JSON includes marker when set; `setBoardAutoDecompose` wire.
- [x] 2.2 Implement service expand + wireCommand + rebuild `service/main.js` until green.

## 3. Host generate adapter + manifest model

- [x] 3.1 Write tests (red): `generateText` wraps `host.generate` and omits `maxOutputTokens`; only `src/host/generate.ts` matches `host.generate`; only triage guest path imports `generateText`; `package.json` capabilities `['sessions','prompt','model']`; service/plugin bundles do not call generate.
- [x] 3.2 Implement `src/host/generate.ts` + manifest until green.

## 4. Guest triage UI, parse, apply, auto-decompose

- [x] 4.1 Write tests (red) on panel **and** page: `section.card-triage` «Уточнить»/«Разложить» only for triage (DOM order after session, before description); projects-not-ready / `NO_MODEL` / `MODEL_FAILED` / parse failure / ambiguous projectName leave triage with no apply; generate prompts include card id/title/description; empty description specify applies; JSON parse + tempId→index (duplicate/unknown tempId errors); exact project name resolution; one `applyAndSave` composite with `boardSlug`; notice `triage_children_already_created` without error styling and without `setEvents` when events unchanged; `DetailState.triageBusy` in `holdsDrafts` (blocks card press/Edit; triageError/notice alone do not hold); Close/`detailId` switch/`clear`/`renderError` clear busy (Escape with `triageBusy` MUST NOT close detail or clear busy); «Авторазложение» after archived with busy/error wiring via `onSetBoardAutoDecompose` (not `setBoardFilters`); per-slug seed; create-only auto (`card.created` / new task id); move-into-triage no auto; enabling switch no retroactive; close→reopen reseeds; slug change reseeds; failed auto no retry; foreign `board-changed` keeps `searchDraft`/`filterGeneration` and syncs auto switch; live reload keeps busy detail when still triage / drops when card left triage; `section.card-events` shows `Triage specified` / `Triage decomposed: N children`; button inventory + coarse touch for `.card-triage-row`.
- [x] 4.2 Implement `boardReady` / `surfaceRenderer` / `boardFilters` / CSS until green; rebuild `panel/*.js`.

## 5. Plugin tools clarify / decompose

- [x] 5.1 Write tests (red): twelve tool ids + self-contained bundle; discovery failures unchanged; `kanban_clarify` (blank title reject, empty description ok, boardSlug); `kanban_decompose` XOR specify vs graph (`assigneeProjectId`), blank boardSlug, idempotent notice in content; show marker line; no model in plugin.
- [x] 5.2 Implement `src/plugin/index.ts` + rebuild `plugin/index.js` until green.

## 6. Purity, format, full suite

- [x] 6.1 Re-run named purity/source suites (`boardPersistenceSource`, domain purity, filter/assignee/session style bans as living): zero `saveBoard(`; capabilities model; `host.generate` only in `generate.ts`; sessions only in `sessions.ts`; no `listProjects`/`listWorktrees` in `src/`; wire omits guest id/nowIso; boardSlug on triage applies; seq contiguous after composites; filter CSS includes `.board-filters-auto-decompose`.
- [x] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [ ] 7.2 Finalize `apply.md` red→green log. Downstream notes: 18 dispatcher; 19 delete/marker cleanup; 24 goal-loop reuses generate; 25 swarm reuses chain helper.
- [ ] 7.3 Write `verify.md` with Purpose covering `triage-orchestration` plus modified deltas (`agent-board-tools`, `board-service`, `board-persistence`, `board-columns`, `board-filters`, `card-creation`, `card-dependencies`, `card-assignee`, `card-editing`, `card-move`, `multi-board`, `live-board`); tick checkboxes; `openspec validate kanban-17-triage-orchestration`.
- [ ] 7.4 Confirm `panel/*.js`, `service/main.js`, `plugin/index.js` rebuilt; stage **explicit pathspecs only** under `src` `tests` `panel` `openspec/changes/kanban-17-triage-orchestration` plus `package.json` / `service` / `plugin` / `scripts` only if changed; verify cached names have no foreign/dotfiles; commit `feat(kanban-17): triage specify decompose and agent tools`.

## 8. Phase D (master)

- [ ] 8.1 `git checkout master`; `git merge --no-ff kanban-17-triage-orchestration -m "Merge branch 'kanban-17-triage-orchestration'"`.
- [ ] 8.2 `openspec archive kanban-17-triage-orchestration --yes`; replace TBD Purpose in new main specs from verify.md.
- [ ] 8.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files); verify cached names; commit `chore(kanban-17): sync specs and archive change`; `bun run check` green on master.
