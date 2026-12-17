## Context

Slices 1–21 delivered columns through idempotent create. Cards have no tenant label. `BoardFilters` is `{ search?, assigneeProjectId?, showArchived? }` with unrecognized keys rejected. Create has no `parentIds`/`tenant`; linking is a separate command. Filter UI has search, assignee, archive, auto-decompose, and dispatcher settings. Guests mutate only via host service `POST /v1/apply` with `boardSlug`.

Queue §22 requires an optional tenant on the card, a tenant filter (including «без тенанта»), create-time inheritance from ordered parents, and composition with living filters under multi-board isolation.

Constraints: no hardcodes / implicit defaults / unapproved length caps; foreign dirty never staged; `null` clears the tenant **filter** because `''` means Без тенанта (slice 7); `parentIds` order drives inheritance (slice 8); replay ignores tenant/parentIds (slice 21). `@openchamber/sdk` `mountSelect` uses `if (activeId) pick(activeId)`, so option id `''` cannot be chosen with Enter — the UI must use a non-empty option id that maps to domain `filters.tenant === ''`.

## Goals / Non-Goals

**Goals:**
- Optional `TaskCard.tenant` with store round-trip and detail edit.
- `BoardFilters.tenant` + `matchesTenantFilter` + filter-bar select on panel and page.
- Create-time inheritance from ordered `parentIds` unless `tenant` is explicit (including explicit empty).
- Plugin create/show and service show JSON carry `tenant` when present.
- Both surfaces; sole writer unchanged.

**Non-Goals:**
- New APPLY_TYPES or event kinds (`card.linked` is not emitted for create-time parents); tenant length/alphabet cap; new manifest capability; recomputing tenant on link/unlink; changing triage decompose to pass parents/tenant; push/PR/worktree.

## Decisions

### 1. Card field and canonical key

- `TaskCard.tenant?: string` — omit when empty; non-empty stored verbatim (no trim).
- Reserved label: the exact string equal to exported constant `NO_TENANT_FILTER_OPTION_ID` (value `__no_tenant__`, defined once in `src/domain/board.ts` and re-exported from the barrel) MUST be rejected on create/update with exact message `Tenant label is reserved` (UI-only select id; never stored on a card or in `BoardFilters.tenant`).
- Serialize/parse: insert after `attachments` in the living task key list (`…, parentIds, triageDecomposedChildIds, scheduledAtIso, dispatchFailureCount, attachments, tenant`).
- **Task** parse rejects `''`, whitespace-only, and non-string with `Invalid task record: malformed fields`. Domain never writes an empty `tenant`.

### 2. Filter field and clear convention

- `BoardFilters.tenant?: string` — `''` = active Без тенанта (cards with absent `tenant`); non-empty = exact `===` match.
- `SetBoardFiltersInput.tenant?: string | null` — `null` clears; omitted = partial patch; `''` sets Без тенанта.
- Canonicalize: unlike `search`, do **not** drop `tenant: ''`. Alone it keeps `filters` present.
- **Filter** parse/serialize accept `tenant` as `''` or any string (including whitespace-only, stored verbatim); non-string → `Invalid board payload in storage`. Do not apply living `search !== ''` omission to `tenant`.
- `matchesBoardFilters` AND-composes `matchesTenantFilter`.
- Allowed filter keys gain `tenant`; unknown keys still throw.

### 3. Create inheritance and parentIds

Shared living gates (replay and miss): empty trimmed title → `Card title is required`; unknown column → `Unknown column: <columnId>` — both **before** idempotency lookup (slice 21). On a keyed **hit**, do not read or validate `tenant`/`parentIds` (including type); return existing `cardId`.

Non-replay `createCard` / apply order after title/column/id gates:

1. **Service wire** (before domain): if `'tenant' in input` and value is neither `null` nor `string` → `Invalid apply wire`. If `'parentIds' in input` and value is neither absent-equivalent nor an array → `Invalid apply wire`. Domain `createCard` only sees `string | null | absent` for tenant and `readonly string[] | absent` for parentIds.
2. **Validate `parentIds`**: key absent or `[]` → omit. Else walk indices in order; for each id apply living `linkCardParent` checks as if linking that parent onto the new card id (self → `Card cannot depend on itself: <id>`; missing → `Card not found: <id>`; duplicate in list → `Parent link already exists: <id>`; cycle → living cycle message). First failure aborts with no board mutation. Open parent means `!isClosedColumn(parent.columnId)` (`done`/`archived` only are closed).
3. **Resolve column**: if requested `columnId === 'ready'` and any accepted parent is open → store `todo`; else store requested column. `card.created.columnId` MUST equal the **persisted** column (after demotion), not the raw request when demoted. No `card.moved` for that demotion. Living dispatcher wake already keys off persisted `ready` — demoted `todo` naturally does not wake; closed-parents `ready` wakes as today. Create still prepends the card to `tasks` and appends only `card.created` (no `card.linked` for create-time parents; `parentIds` live on the card document).
4. **Resolve tenant**: key absent → first accepted parent with non-empty `tenant`; none → omit. Key present: reserved sentinel → `Tenant label is reserved`; `null`/`''`/whitespace-only → omit; else verbatim.
5. Insert card with optional `parentIds` + optional `tenant`.

Inheritance never runs in `linkCardParent` / `unlinkCardParent` / `updateCard`.

### 4. Update and events

- `UpdateCardInput.tenant?: string | null` — absent preserves; present uses create clear/set rules (including reserved-label reject).
- `CardUpdatedField` adds `'tenant'` after `priority`.
- `changedCardFields` compares prev/next `tenant` (absent vs present).
- Detail UI: empty tenant field **always** sends `tenant: null` (or `''`) on save so clear works; non-empty sends the string verbatim. Never omit the key when the user edited the tenant field.

### 5. UI

- Filter: `div.board-filters-tenant` after assignee; `mountSelect` label `Filter by tenant`; placeholder `All tenants`; clear `Clear tenant`; busy owner `tenant`.
- Fixed option `{ id: NO_TENANT_FILTER_OPTION_ID, label: 'Без тенанта' }` (capital Б). Selecting it calls `onSetBoardFilters({ tenant: '' })`. When `filters.tenant === ''`, select `value` is `NO_TENANT_FILTER_OPTION_ID`. Other options = distinct non-empty card tenants from all `board.tasks` (archived + hidden included), `tasks` order, first-seen; orphan selected non-empty filter value stays as an option. Mapping between option id and `BoardFilters.tenant` lives only in `boardFilters.ts` / renderer callbacks.
- Detail: tenant text field as in Decision 4.
- Create form: title-only (unchanged).

### 6. Service / plugin

- Apply wire: create/update/filter accept the new fields; non-replay type errors → `Invalid apply wire` at the service boundary (not thrown as a domain create message for type mismatches).
- Show JSON: include `tenant` only when present; omit from `parents[]`.
- `kanban_create`: omit → inherit; `null`/`""` → explicit empty; forward `parentIds`.
- `APPLY_TYPES` length unchanged.

### 7. Alternatives considered

- Separate `setCardTenant` apply type → rejected (update already edits card fields).
- Recompute tenant on every link → rejected (queue says create inheritance; would surprise edits).
- Option id `''` for Без тенанта → rejected (SDK Enter uses truthy `activeId`).
- Case-insensitive tenant match → rejected (exact equality; no silent normalize).

## Risks / Trade-offs

- [Orphan filter value after last card with that tenant is deleted] → Keep selected option; do not auto-clear (same spirit as unmatched assignee note).
- [Whitespace-only filter matches nothing] → Documented; user clears via Clear tenant / `null`.
- [Decompose children get no inherited tenant] → Explicit non-change; later slices may pass `parentIds`/`tenant` on create if product wants it.
- [Reserved `__no_tenant__` collides with a desired label] → Rejected as card tenant with a clear error; recommend a different label.
- [Tenant strings unbounded] → Recommend a length cap later; do not install without approval.

## Migration Plan

No data migration. Boards without `tenant` / filter `tenant` load unchanged. Rebuild `panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js`. Rollback to slice 21: documents with `filters.tenant` fail slice-21 deserialize (unknown filter key). Documents with only `task.tenant` load on slice 21 but **silently drop** the task field on parse (living whitelist); the label is lost until upgraded again.

## Open Questions

None.
