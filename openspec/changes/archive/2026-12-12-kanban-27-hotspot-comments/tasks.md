Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Confirmation-only: `5.1` may tick when green if living tests already cover the listed regressions without a new red. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B`) creates branch `kanban-27-hotspot-comments` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`.

One Shell call = one command (PowerShell). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs. Never stage `.openspec.yaml`. Never `git add` a whole change directory.

Purity / contracts:
- Domain: zero DOM/sdk/FS; hotspot helpers pure.
- Guests via `host.serviceRequest` + `boardSlug`; sole writer = service; zero `saveBoard(` in `boardReady`.
- Prefix exact `hotspot:`; path equality exact string; threshold ≥2 on board document.
- `APPLY_TYPES` length **36**; update every test that asserts 35.
- Preserve tenant/skills/model/goal/pr on comment append.
- No hardcodes / implicit defaults / new limits; no lint silence / `--no-verify` / push / PR / worktree / dotfile staging.

Exact strings (tests MUST match verbatim):
- `завести карточку на файл`
- `Invalid apply wire`
- `hotspot-file:` (idempotency prefix)
- Living comment errors unchanged

## B. Phase B (planning commit)

- [ ] B.1 On integration branch (`master`), confirm dirty set is only this change’s planning files under `openspec/changes/kanban-27-hotspot-comments/` (no unexpected `src/`/`tests/`/`panel/`).
- [ ] B.2 `git checkout -b kanban-27-hotspot-comments`.
- [ ] B.3 Stage explicit pathspecs under `openspec/changes/kanban-27-hotspot-comments/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit planning.

## 0. Pre-flight

- [ ] 0.1 Confirm HEAD is branch `kanban-27-hotspot-comments` (no worktree). Create `apply.md` stub. Baseline `bun test` exit 0; record in `apply.md`.

## 1. Domain hotspot helpers

- [ ] 1.1 Write tests (red): `tests/hotspotCommentsDomain.test.ts` for prefix case-sensitivity, empty suffix, path equality without trim/case-fold, `hotspotPathsOnBoard` counts, `hotspotPathsEligibleForAction` threshold, `findHotspotFileCardId` title+description match, lineage preserve on `addComment`/`addAgentComment` with PR+goal+tenant fields; domain purity exports from `src/domain/index.ts`.
- [ ] 1.2 Implement `src/domain/hotspotComments.ts` (+ barrel) until green.

## 2. Service composite + APPLY_TYPES

- [ ] 2.1 Write tests (red): `tests/hotspotCommentsService.test.ts` for `APPLY_TYPES` length 36; composite not in `wireCommand`; idempotent existing title+description → 200 `cardId` no write no emit; first create → triage card title+description path, idempotency key `hotspot-file:<path>`, one write one emit; invalid wire; multi-board isolation; `expandEnsureHotspotFileCard` command order.
- [ ] 2.2 Implement `src/service/hotspotWire.ts`, `src/service/app.ts` (APPLY_TYPES + composite branch + idempotent pre-check); rebuild `service/main.js`; update `tests/service.test.ts`, `tests/swarmTemplateService.test.ts`, `tests/prCompletionContractService.test.ts`, `tests/goalLoopService.test.ts` length 36 until green.

## 3. Guest UI + CSS

- [ ] 3.1 Write tests (red): `tests/hotspotCommentsGuest.test.ts` for `hotspot-comment` / `hotspot-file-action` testids, Russian label, threshold gating, `openDetail` on success, `boardReady` zero `saveBoard(`, CSS classes `.card-comment-hotspot` and `.hotspot-file-action` in `panel/style.css`.
- [ ] 3.2 Implement `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, `panel/style.css`; rebuild `panel/main.js`, `panel/page.js` until green.

## 4. Store (if needed)

- [ ] 4.1 Confirm idempotency round-trip covered; add store test only if red gap in `tests/hotspotCommentsStore.test.ts`.
- [ ] 4.2 Implement store only if tests require.

## 5. Cross-cutting

- [ ] 5.1 Regression: PR/goal/tenant suites still green.
- [ ] 5.2 Separate Shell: `bun test`; `bun run format`; `bun run typecheck`; `bun run lint` — all green.

## 6. Apply / verify / Phase C commit

- [ ] 6.1 `bun run check` exit 0 on feature branch.
- [ ] 6.2 Finalize `apply.md` red→green log.
- [ ] 6.3 Write `verify.md`; `openspec validate kanban-27-hotspot-comments`.
- [ ] 6.4 `bun run build`; stage explicit pathspecs under `src` `tests` `panel` `service` and change apply/verify/tasks; commit `feat(kanban-27): hotspot comments file-card action`.

## 7. Phase D (master)

- [ ] 7.1 `git checkout master`. Then `git merge --no-ff kanban-27-hotspot-comments -m "Merge branch 'kanban-27-hotspot-comments'"`.
- [ ] 7.2 `openspec archive kanban-27-hotspot-comments --yes`; sync Purpose from `verify.md`.
- [ ] 7.3 Stage `openspec/specs` and `openspec/changes` for archive; commit `chore(kanban-27): sync specs and archive change`; `bun run check` green on master.