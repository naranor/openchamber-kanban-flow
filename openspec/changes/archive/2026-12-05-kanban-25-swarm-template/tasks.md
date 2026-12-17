Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Confirmation-only: `5.1` may tick when green if living tests already cover the listed regressions without a new red. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-25-swarm-template` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`. Commits: Phase B planning, `6.4` feat, `7.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule (user-approved for this SFF run): ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir. Never `git add` a whole change directory; always list explicit files (exclude `.openspec.yaml`).

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports.
- Guests via `host.serviceRequest` + `boardSlug`; sole writer = service; one `applyAndSave` per swarm.
- Expand uses create-time `parentIds` only (no `linkCardParent` in swarm chain); root note via `updateCard`; journal-only `recordSwarmTemplateApplied`.
- Guest resolves project names via `ProjectsState` + `resolveProjectName`; wire uses `assigneeProjectId`; guest form omits `tenant`.
- Preserve tenant inheritance / explicit wire tenant; never set goal or pin on created cards.
- No invented max-N; form default N=1 only. No lint silence/`--no-verify`/push/PR/worktree/dotfile staging.

Exact strings (tests MUST match verbatim):
- `Card title is required`
- `Project id is required`
- `Invalid apply wire`
- `Ambiguous project name: ` (prefix + name)
- `Projects are still loading`
- `Swarm workers are required`

## B. Phase B (planning commit)

- [ ] B.1 On integration branch (`master`), confirm dirty set is only the foreign allowlist above plus this change’s planning files under `openspec/changes/kanban-25-swarm-template/` (no unexpected `src/`/`tests/`/`panel/`).
- [ ] B.2 `git checkout -b kanban-25-swarm-template`.
- [ ] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-25-swarm-template/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [ ] 0.1 Confirm HEAD is branch `kanban-25-swarm-template` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain journal + delete prune

- [ ] 1.1 Write tests (red): `tests/swarmTemplateDomain.test.ts` for `recordSwarmTemplateApplied` appends `card.swarm_template_applied` on root with locked payload, `eventsForCard(rootId)` includes it, empty `workerIds` throws, board tasks unchanged, domain purity. Extend `tests/deleteCardDomain.test.ts` for prune (worker filter, last worker drops, verifier/assembler drop, root drop) + `eventReferencesDeletedId` covers swarm refs.
- [ ] 1.2 Implement `src/domain/events.ts` + `src/domain/deleteCard.ts` (+ barrel if needed) until green.

## 2. Store round-trip

- [ ] 2.1 Write tests (red) in `tests/swarmTemplateStore.test.ts`: serialize/deserialize `card.swarm_template_applied`; malformed empty `workerIds` / missing verifier → invalid-board style error.
- [ ] 2.2 Implement `src/store/boardRepository.ts` until green.

## 3. Service expand + APPLY_TYPES + wake

- [ ] 3.1 Write tests (red) in `tests/swarmTemplateService.test.ts`: `APPLY_TYPES` length 35; `applySwarmTemplate` in composite `if` with triage (not in `wireCommand`); expand order (root create → update with `priorityText: ''` → workers+assignee → verifier+assignee → assembler+assignee → record); no `linkCardParent`; blank title → HTTP 400 + `Card title is required`; `workers: []` → HTTP 400 + `Swarm workers are required`; blank assignee → HTTP 400 + `Project id is required`; structural `workers` non-array → HTTP 400 + `Invalid apply wire`; all rejects: unchanged bytes + zero writes + zero emits; success: topology, `rootDescription: "Shared plan"`, assignees, omit goal_* and pin keys (`skills`/`model`/`modelProvider`), verifier stays `todo` with open worker parents, one write + one `kanban-flow.board-changed`; after apply close all workers → verifier becomes `ready` under living rules; wake `claim+stale` for new ready and `undefined` when no new ready; inject `nowIso`/`newId`; tenant `""` / non-empty / omit inheritance.
- [ ] 3.2 Implement `src/service/swarmWire.ts`, `src/service/app.ts` (APPLY_TYPES + composite if, MUST NOT `wireCommand` case), `src/service/dispatcher.ts` explicit wake branch + wake-matrix comment listing `applySwarmTemplate`; rebuild `service/main.js` until green.

## 4. Guest UI + projects gate

- [ ] 4.1 Write tests (red) in `tests/swarmTemplateGuest.test.ts` (+ UI): both surfaces `data-testid="swarm-template"` / «Шаблон swarm»; default N=1 add/remove floor; projects loading/error/ambiguous block apply (no POST + zero new cards; error text byte-identical to triage for same ProjectsState); resolved ids on wire (not names); guest wire omits `tenant`, `skills`, `model`, `modelProvider`, goal fields; submit disabled while in-flight; apply/gate failure keeps fields + `div.swarm-template-error` verbatim + board renderer not cleared; timeline label `Swarm template: <n> workers`; multi-board slug + abandon form + stale ignored + return to S reloads from service; CSS `.swarm-template*` present; `BOARD_COLUMNS` inventory unchanged with swarm chrome.
- [ ] 4.2 Implement `src/ui/**` (`boardReady`, `surfaceRenderer`, `cardEvents`), `panel/style.css`; rebuild `panel/main.js` and `panel/page.js` until green.

## 5. Cross-cutting + format

- [ ] 5.1 Write/adjust tests (red or confirm green): goal-loop omit already covered in 3.1; triage `resolveProjectName` strings unchanged; existing triage specify/decompose suites still green; wake-matrix comment / test lists `applySwarmTemplate` with newly-created-ready predicate; living `BOARD_COLUMNS` length 8 with swarm chrome.
- [ ] 5.2 Four separate Shell calls: `bun test`; then `bun run format`; then `bun run typecheck`; then `bun run lint` — all green.

## 6. Apply / verify / Phase C commit

- [ ] 6.1 `bun run check` exit 0 on the feature branch.
- [ ] 6.2 Finalize `apply.md` red→green log. Downstream notes: 26 PR contract / 27 hotspot; recommend optional user-approved max-N for swarm workers — not installed.
- [ ] 6.3 Write `verify.md` Purpose covering every delta under `specs/` (`swarm-template`, `board-service`, `board-persistence`, `board-dispatcher`, `card-creation`, `card-editing`, `card-assignee`, `card-dependencies`, `multi-board`, `live-board`, `triage-orchestration`, `goal-loop`); tick checkboxes; `openspec validate kanban-25-swarm-template`.
- [ ] 6.4 `bun run build`; stage **explicit file pathspecs only** under `src` `tests` `panel` (if touched) and planning/apply/verify under `openspec/changes/kanban-25-swarm-template` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-25): atomic swarm template DAG apply`.

## 7. Phase D (master)

- [ ] 7.1 Two Shell calls, no semicolon: first `git checkout master`. Then `git merge --no-ff kanban-25-swarm-template -m "Merge branch 'kanban-25-swarm-template'"`.
- [ ] 7.2 `openspec archive kanban-25-swarm-template --yes`; replace TBD Purpose in synced specs with Purpose from `verify.md`; confirm living specs reflect swarm-template.
- [ ] 7.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-25): sync specs and archive change`; `bun run check` green on master.
