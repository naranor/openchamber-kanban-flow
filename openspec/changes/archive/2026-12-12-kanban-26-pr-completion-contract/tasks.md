Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Confirmation-only: `5.1` may tick when green if living tests already cover the listed regressions without a new red. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-26-pr-completion-contract` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`. Commits: Phase B planning, `6.4` feat, `7.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir. Never `git add` a whole change directory; always list explicit files (exclude `.openspec.yaml`).

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports.
- Guests via `host.serviceRequest` + `boardSlug`; sole writer = service; zero `saveBoard(` in `boardReady`.
- `PrCompletionChecksPort` required on service options; production unavailable adapter; no invented GitHub client; no `sourceControl`.
- Bind only on first green via service post-process; clear contract clears bind; sticky never replaces.
- Preserve `tenant` / `skills` / `model` / `modelProvider` / `goal*`; swarm create-as-done ungated.
- No hardcodes / implicit defaults / new limits; no lint silence / `--no-verify` / push / PR / worktree / dotfile staging.

Exact strings (tests MUST match verbatim):
- `Invalid pull request completion contract`
- `Invalid apply wire`
- `Pull request checks are inaccessible`
- `No open pull request for owner/repo`
- `Ambiguous open pull requests for owner/repo`
- `Goal judge match required`

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm dirty set is only this change’s planning files under `openspec/changes/kanban-26-pr-completion-contract/` (no unexpected `src/`/`tests/`/`panel/`).
- [x] B.2 `git checkout -b kanban-26-pr-completion-contract`.
- [x] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-26-pr-completion-contract/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-26-pr-completion-contract` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain fields + reject command + updateCard

- [x] 1.1 Write tests (red): `tests/prCompletionContractDomain.test.ts` for `TaskCard` fields `prCompletionContract`/`prBoundUrl` omit-when-unset and canonical order after `goalContinueFailedReplyHash`; `updateCard` shape accept (`owner/repo` without `#`/`/pull/`, GitHub-style URL with ignored search+hash and trailing `/` stripped); reject invalid shape with `Invalid pull request completion contract`; clear (`null`/blank) clears both; non-clear edit keeps `prBoundUrl`; key-absent leaves both; `CardUpdatedField` includes `prCompletionContract`; `recordPrCompletionRejected` is an internal `BoardCommand` applied via `applyBoardCommand` returning `BoardCommandResult` with exactly one event and contiguous seq, without moving column/changing bind, and is **not** in guest `APPLY_TYPES`; domain purity. Extend lineage preserve tests for tenant/skills/model/goal alongside contract edit.
- [x] 1.2 Implement `src/domain/board.ts`, `src/domain/events.ts` (+ barrel) until green.

## 2. Store round-trip

- [x] 2.1 Write tests (red) in `tests/prCompletionContractStore.test.ts`: serialize/deserialize PR fields and `card.pr_completion_rejected`; malformed reason/checkLinks → invalid-board style error; malformed PR field types on tasks fail validation; round-trip preserves tenant/skills/model/goal* with PR keys.
- [x] 2.2 Implement `src/store/boardRepository.ts` until green.

## 3. Service port + done gate

- [x] 3.1 Write tests (red) in `tests/prCompletionContractService.test.ts`: required `prCompletionChecks` option (no in-app fallback); gate only when `prCompletionContract` and/or `prBoundUrl` (neither → skip); `APPLY_TYPES` length stays 35 and omits `recordPrCompletionRejected`; unavailable adapter always inaccessible with `checkLinks: []`; empty contract skips port; unbound URL → query `contract-url`; unbound `owner/repo` → query `repo`; green complete sets `prBoundUrl` once; later green keeps `prBoundUrl`; bind + different contract → query `bound-url`; rejected/inaccessible → journal + emit + HTTP 400 + column unchanged; known rejected checks use non-empty `checkLinks`; invalid green.prUrl → inaccessible path; port throw → inaccessible; map missing/pending/failed/cancelled/stale/unread/merged/closed → rejected + no bind; repo 0/>1 with exact reasons `No open pull request for owner/repo` / `Ambiguous open pull requests for owner/repo`; `moveCard`→`done` gated; move→`todo` skips port; already-in-done move skips port; re-complete already-`done` + reject stays `done` + journal; open-parents error skips port/no PR journal; goal mismatch skips port (`Goal judge match required`); goal match + inaccessible still journals; blank-summary on contracted card → zero write/emit/no PR journal; ordinary non-PR domain reject still no write/emit; contracted `running` + inaccessible → no run-close / no `completionSummary`; createCard with PR keys → `Invalid apply wire`; updateCard with `prBoundUrl` key → `Invalid apply wire`; updateCard spreads `prCompletionContract`; show JSON omit-when-unset and parents omit PR keys; swarm create-as-done does not call port; multi-board isolation.
- [x] 3.2 Implement `src/service/prCompletionChecks.ts`, gate in `src/service/app.ts`, wire `main.ts` with unavailable port; rebuild `service/main.js` until green.

## 4. Guest UI + plugin

- [x] 4.1 Write tests (red) in `tests/prCompletionContractGuest.test.ts` (+ plugin if separate): both surfaces `data-testid="pr-completion-contract"`; `prBoundUrl` read-only when set; detail save spreads contract when touched; key-absent guest edit leaves PR fields; complete/move shows 400 reason and keeps draft summary; timeline/`formatEventSummary` includes rejection reason; open detail + reject emit refreshes events (live-board); `boardReady.ts` zero `saveBoard(`; plugin complete surfaces inaccessible reason; plugin create omits both PR keys; `kanban_show` lines for contract/bind when set; CSS `.pr-completion-contract*` present.
- [x] 4.2 Implement `src/ui/**` (incl. `cardEvents`), `panel/style.css`, `src/plugin/index.ts`; rebuild `panel/main.js`, `panel/page.js`, `plugin/index.js` until green.

## 5. Cross-cutting + format

- [x] 5.1 Write/adjust tests (red or confirm green): bulk done isolation with one contracted failure; assert `BOARD_COLUMNS` equals living eight-status constant from `src/domain`; goal/swarm/tenant regression suites still green.
- [x] 5.2 Four separate Shell calls: `bun test`; then `bun run format`; then `bun run typecheck`; then `bun run lint` — all green.

## 6. Apply / verify / Phase C commit

- [x] 6.1 `bun run check` exit 0 on the feature branch.
- [x] 6.2 Finalize `apply.md` red→green log. Downstream notes: 27 hotspot; recommend wiring a real host PR-checks adapter when OpenChamber exposes one — not invented here.
- [x] 6.3 Write `verify.md` Purpose covering every delta under `specs/`; tick checkboxes; `openspec validate kanban-26-pr-completion-contract`.
- [x] 6.4 `bun run build`; stage **explicit file pathspecs only** under `src` `tests` `panel` (if touched) and planning/apply/verify under `openspec/changes/kanban-26-pr-completion-contract` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-26): PR completion contract gate`.

## 7. Phase D (master)

- [x] 7.1 Two Shell calls, no semicolon: first `git checkout master`. Then `git merge --no-ff kanban-26-pr-completion-contract -m "Merge branch 'kanban-26-pr-completion-contract'"`.
- [x] 7.2 `openspec archive kanban-26-pr-completion-contract --yes`; replace TBD Purpose in synced specs with Purpose from `verify.md`; confirm living specs reflect pr-completion-contract.
- [x] 7.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-26): sync specs and archive change`; `bun run check` green on master.
