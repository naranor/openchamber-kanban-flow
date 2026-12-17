Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed — **except** confirmation-only tasks noted below, which tick when green. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-22-tenant-filter` and commits planning artifacts. Phase C = sections `0`–`7` on that branch (no git worktree). Phase D = section `8` on `master`. Commits: Phase B planning, `7.4` feat, `8.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule (user-approved for this SFF run): ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports.
- Guests via `host.serviceRequest` + `boardSlug`; sole writer = service.
- `NO_TENANT_FILTER_OPTION_ID === '__no_tenant__'`; never store that string on card or in `filters.tenant`; UI maps it ↔ domain `''`.
- No tenant length/alphabet cap; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- Inheritance only in `createCard` when `tenant` key absent; link/unlink/update without key do not recompute.
- Replay ignores `tenant`/`parentIds`; demoted ready→todo does not wake.

Exact strings (tests MUST match verbatim):
- `Card title is required`
- `Unknown column: <columnId>`
- `Card not found: <id>`
- `Card cannot depend on itself: <id>`
- `Tenant label is reserved`
- `Invalid apply wire`
- `Invalid task record: malformed fields`
- `Invalid board payload in storage`
- `Project id is required` (living assignee; unchanged)

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm dirty set is only the foreign allowlist above plus this change’s planning files under `openspec/changes/kanban-22-tenant-filter/` (no unexpected `src/`/`tests/`/`panel/`).
- [x] B.2 `git checkout -b kanban-22-tenant-filter`.
- [x] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-22-tenant-filter/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-22-tenant-filter` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain tenant + filters + create inheritance

- [x] 1.1 Write tests (red): export `NO_TENANT_FILTER_OPTION_ID`; `BoardFilters`/`SetBoardFiltersInput` tenant patch (`''` active alone; `null` clears; sentinel throws `Tenant label is reserved`; whitespace filter `'   '` stored verbatim and every `visibleCardsInColumn` empty; exact case-sensitive match; combines with search/assignee/archive); `createCard` inherit first non-empty parent tenant in `parentIds` order; explicit `null`/`''`/whitespace override (no inherit); explicit non-empty `tenant: 'other'` overrides parent `'acme'`; reserved reject; `parentIds` validation (missing/self/duplicate/cycle); ready+open parent → persisted `todo`, `card.created.columnId` is `todo`, exactly one `card.created` and no `card.moved`/`card.linked`; `updateCard` absent preserves / `null`/`''`/whitespace clears / reserved rejects; same `'acme'` again does not grow tenant `changedFields`; `CardUpdatedField` order `title`, `description`, `priority`, `tenant`; `linkCardParent`/`unlinkCardParent` preserve tenant; domain purity.
- [x] 1.2 Implement domain (`board.ts`, barrel re-export of `NO_TENANT_FILTER_OPTION_ID` from `src/domain/index.ts`, `events.ts` changedFields + create columnId from persisted card) until green.

## 2. Store round-trip

- [x] 2.1 Write tests (red): task `tenant` immediately after `attachments` in serialized key order; reject empty/whitespace/non-string task tenant (`Invalid task record: malformed fields`); filter `tenant` including `''` with canonical filter key order `search`, `assigneeProjectId`, `showArchived`, `tenant`; non-string filter tenant → `Invalid board payload in storage`; unknown filter keys still throw; preserve tenant across unrelated serialize paths.
- [x] 2.2 Implement `boardRepository.ts` until green.

## 3. Service apply + show JSON

- [x] 3.1 Write tests (red): create/update/filter tenant wire; non-string tenant on create/update/setBoardFilters → `Invalid apply wire`; non-array `parentIds` → `Invalid apply wire`; replay ignores tenant/parentIds and NEVER wakes (even when stored card is `ready`); demoted ready create no wake; closed-parents ready still wakes; tenant-only `setBoardFilters` persists filter and appends zero journal events; show JSON includes `tenant` when present, omits when absent, omits on `parents[]`.
- [x] 3.2 Implement `src/service/**` until green; rebuild `service/main.js`.

## 4. Plugin

- [x] 4.1 Write tests (red): `kanban_create` optional `tenant`/`parentIds` (omit→inherit; null/`""`→explicit empty); `kanban_show` cites tenant when present and omits any tenant substring when the card has no tenant key.
- [x] 4.2 Implement plugin until green; rebuild `plugin/index.js`.

## 5. Filter UI + detail tenant field

- [x] 5.1 Write tests (red): `div.board-filters-tenant` after assignee before archived; label `Filter by tenant`; placeholder `All tenants`; `Без тенанта` option id = `NO_TENANT_FILTER_OPTION_ID` maps to `tenant: ''`; Clear tenant; options from all tasks including archived and search-hidden; orphan value stays; empty board mounts control as fourth filter control; create form title-only (no tenant field) and `onCreateCard` omits `tenant`/`parentIds` on both surfaces; detail tenant field clear sends null/`''`; switch `ops`→`default` shows `All tenants` unset and leaves `ops` filter stored; busy/error owner `tenant`.
- [x] 5.2 Implement `boardFilters.ts`, `surfaceRenderer.ts`, `boardReady.ts` as needed until green; rebuild `panel/main.js` and `panel/page.js`.

## 6. Cross-cutting + format

- [x] 6.1 Write/adjust tests (red or confirm green): triage decompose children omit tenant after create and after link; live-board foreign reload with `filters.tenant === ''` syncs select to `NO_TENANT_FILTER_OPTION_ID` without bumping `filterGeneration` and keeps in-flight `searchDraft`; empty board with `filters.tenant === ''` keeps `visibleColumns` as seven `triage`..`done` (+ follows visibleColumns); bulk visibility uses tenant filter; search does not match tenant text.
- [x] 6.2 Four separate Shell calls (each `required_permissions: ["all"]`): `bun test`; then `bun run format`; then `bun run typecheck`; then `bun run lint` — all green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Finalize `apply.md` red→green log. Downstream notes: recommend optional user-approved tenant length cap — not installed; slice 23+ preserve `tenant`.
- [x] 7.3 Write `verify.md` Purpose covering all modified capabilities; tick checkboxes; `openspec validate kanban-22-tenant-filter`.
- [x] 7.4 `bun run build`; stage **explicit file pathspecs only** under `src` `tests` `panel` (if touched) and planning/apply/verify under `openspec/changes/kanban-22-tenant-filter` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-22): optional tenant label and board filter`.

## 8. Phase D (master)

- [x] 8.1 Two Shell calls, no semicolon: first `git checkout master`. Then `git merge --no-ff kanban-22-tenant-filter -m "Merge branch 'kanban-22-tenant-filter'"`.
- [x] 8.2 `openspec archive kanban-22-tenant-filter --yes`; replace TBD Purpose in synced specs with Purpose from `verify.md`; confirm living specs reflect tenant label + filter.
- [x] 8.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-22): sync specs and archive change`; `bun run check` green on master.
