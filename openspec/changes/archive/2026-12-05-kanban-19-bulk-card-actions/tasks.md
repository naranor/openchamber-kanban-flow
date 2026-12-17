Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-19-bulk-card-actions` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`. Commits: Phase B planning, `6.4` feat, `7.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`; required `boardSlug`.
- `deleteCard`: sole journal REPLACE path; never `unlinkCardParent`; promote-only recount ≠ D4; `renumberEventSeqs`; chain forbid exact message.
- No invented limits/defaults; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- Do not re-own live `board-changed` reload.

Exact refuse strings (tests MUST match):
- `Cannot complete multiple cards with the same summary`
- `Cannot bulk-move cards that form a dependency cycle`
- `Use card detail to request or move to review`
- `Start and dispatcher own running`
- `Hidden by filters`
- `Already unassigned`
- `Unblock from card detail first`
- `deleteCard requires priorEvents`
- `deleteCard is not allowed in command chains`

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm only expected foreign dirty files (per dirty-file rule).
- [x] B.2 `git checkout -b kanban-19-bulk-card-actions`.
- [x] B.3 Stage explicit pathspecs under `openspec/changes/kanban-19-bulk-card-actions/` only (never stage `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-19-bulk-card-actions` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain deleteCard + applyBoardCommand + store

- [x] 1.1 Write tests (red): `deleteCard` removes task/comments/runAttempts; children remain in `tasks`; strips survivor `parentIds`/`triageDecomposedChildIds`; promote-only `todo→ready` even when deleted parent was closed; regression that `unlinkCardParent` of a closed parent does **not** promote (D4 still); prune by `cardId`/`parentId`/`childIds`; cascade `card.moved`; `renumberEventSeqs` contiguous; no `card.deleted`; never calls `unlinkCardParent`; running/open attempt → abandoned no summary + omit session; missing id; `applyBoardCommand` requires `priorEvents` for delete; chain throws forbid message; BoardCommand primitives count 26; invariant no deleted id left in journal.
- [x] 1.2 Implement domain/store until green.

## 2. Service APPLY_TYPES + replace persist + wake

- [x] 2.1 Write tests (red): `APPLY_TYPES` length 28; guest wire `{ id }` only / `nowIso` rejected; `deleteCard` REPLACE persist + response full events; other types still APPEND; wake claim+stale iff `readyEligible` or `runningCount` changed — define `readyEligible` as ready cards with `openParentsOf.length===0` (ready+open parent excluded); scenarios: inert archived → no wake; delete running → wake; promote children → wake; rebuild `service/main.js`.
- [x] 2.2 Implement `src/service/**` until green.

## 3. Bulk UI module + boardReady glue

- [x] 3.1 Write tests (red) panel and page (shared selection module): checkboxes + `stopPropagation` on click and keydown (card keyboard ignores checkbox target); bulk bar + Clear; freeze `selection ∩ visible` (mid-batch filter reveal does not enlarge targets); `Hidden by filters` + `N selected (M hidden)`; bulk status reuses living intercepts (no silent `moveCard` into `done`/`blocked`); parent-first moves with ties = `board.tasks` order, including archive after one confirm; cycle refuse (0 applies); blocked source `Unblock from card detail first`; whole-action refuse review/running **before any apply**; bulk done = N per-card complete prompts + shared-summary refuse; bulk block shared prompt with per-card same-reason→triage; reassign/clear/`Already unassigned` + open-attempt clear continue, all in `tasks` order; delete confirm → sequential `deleteCard` in `tasks` order; successful delete drops only that id from selection; after **each** successful bulk step `renderBoard`; partial success / open-parent continue; mid-batch missing card + continue after foreign `board-changed`; selection clear on board switch/dispose; detail closes after delete; own-apply `deleteCard` sets unread cursor to `max(seq)` of returned full events (or `0`) and recomputes panel badge; CSS + control inventory (checkboxes, bar actions, Clear) vs living board-columns counts.
- [x] 3.2 Implement `src/ui/bulkCardActions.ts`, renderer mounts, `boardReady` sequential apply + `renderBoard`, CSS until green; rebuild `panel/*.js`.

## 4. Plugin / agent inventory

- [x] 4.1 Write tests (red): APPLY count 28; no new bulk/multi-id agent tool; single-card `deleteCard` type allowed on APPLY_TYPES if generic path covers it.
- [x] 4.2 Implement plugin allowlist/docs as needed + rebuild `plugin/index.js` until green.

## 5. Purity, format, full suite

- [x] 5.1 `bun test` purity/source suites: zero `saveBoard(`; domain purity; no guest nowIso on delete wire; capabilities unchanged.
- [x] 5.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 6. Apply / verify / Phase C commit

- [x] 6.1 `bun run check` exit 0 on the feature branch.
- [x] 6.2 Finalize `apply.md` red→green log. Downstream notes: 20 attachments; bulk same-summary enforced; prune+seq done.
- [x] 6.3 Write `verify.md` Purpose covering `bulk-card-actions` plus all modified capabilities; tick checkboxes; `openspec validate kanban-19-bulk-card-actions`.
- [ ] 6.4 `bun run build`; confirm `panel/main.js`, `panel/page.js`, `service/main.js` (and `plugin/index.js` if changed); stage **explicit pathspecs only** under `src` `tests` `panel` `openspec/changes/kanban-19-bulk-card-actions` plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-19): bulk card actions and deleteCard`.

## 7. Phase D (master)

- [ ] 7.1 `git checkout master`; `git merge --no-ff kanban-19-bulk-card-actions -m "Merge branch 'kanban-19-bulk-card-actions'"`.
- [ ] 7.2 `openspec archive kanban-19-bulk-card-actions --yes`; replace TBD Purpose in new main specs from verify.md.
- [ ] 7.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files); commit `chore(kanban-19): sync specs and archive change`; `bun run check` green on master.
