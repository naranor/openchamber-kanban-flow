## Design Summary

Slice 22 (`kanban-22-tenant-filter`) adds an **optional tenant label** on each card and a **tenant filter** on the board filter bar. Empty / absent tenant is a first-class filter value whose UI label is **`Без тенанта`** (queue). The filter combines with living search, assignee, and show-archived filters and stays scoped to the selected board document.

A new card **without its own tenant** inherits the **first non-empty** parent tenant, walking `parentIds` in the **order parents are passed** on create (locked by slice 8: preserve `parentIds` insertion order). An **explicit** tenant on create — including an explicit empty value — **overrides** inheritance. Inheritance runs **only inside `createCard`** when the `tenant` key is absent; later `linkCardParent` / `unlinkCardParent` / `updateCard` without a `tenant` key never recompute the label. Guests write only through the host service (`POST /v1/apply` + `boardSlug`). No new manifest capability.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 22. Locked obligations from earlier slices:

- **07 / board-filters**: extend `BoardFilters` with `tenant`; clear the filter via `null` because `''` means “Без тенанта”; plug `matchesTenantFilter` into the existing predicate pipeline; extend `parseBoardFilters` / `serializeBoardFilters` allowed keys (today unrecognized keys throw).
- **08 / card-dependencies**: `parentIds` array order is the inheritance order; this slice owns extending `CreateCardInput` with ordered `parentIds` used for inheritance (and setting those parents on the new card when provided).
- **09**: filters remain view-state (no event for `setBoardFilters`). Tenant edits that go through `updateCard` keep living `card.updated` behavior. Create still appends `card.created` once.
- **11**: sole writer = host service; guests/plugin use apply wire with `boardSlug`.
- **15**: filters and cards stay per board; another board’s cards never appear; same tenant string on another slug is unrelated.
- **19**: bulk targets still use visible ∩ selected (tenant filter participates via `matchesBoardFilters`).
- **21**: a keyed **replay** create returns the existing `cardId` and **ignores** that request’s `tenant` and `parentIds` (no re-inheritance, no parent validation from the replay payload).

**Intentional product clarifications** (queue leaves these open; this slice locks them):

1. **Card storage**: `TaskCard.tenant?: string`. Non-empty labels are stored **verbatim** (no trim). Empty string, whitespace-only strings, and clear sentinels result in the key being **omitted** (no `tenant: ''` on the card). Filter value `''` (UI label `Без тенанта`) matches cards where `tenant` is absent. Canonical task key order inserts `tenant` immediately after `attachments`: `…, parentIds, triageDecomposedChildIds, scheduledAtIso, dispatchFailureCount, attachments, tenant` (each key only when present). Store `parseTaskCard`: when `'tenant' in raw`, value MUST be a string with at least one non-whitespace character (stored verbatim); `''`, whitespace-only, or non-string → `Invalid task record: malformed fields`. Absent key → omit. Domain never writes an empty `tenant`.
2. **Create wire / domain**: `CreateCardInput` gains optional `tenant?: string | null` and optional `parentIds?: readonly string[]`.
   - **Keyed replay hit** (slice 21): request `tenant` and `parentIds` are **not read and not validated** (including type); return existing `cardId`.
   - **Non-replay — `parentIds` first**: absent or `[]` → omit. Non-empty → validate the **entire** list in array order before insert with living link messages (first missing id → `Card not found: <id>`; blank / duplicate / self / cycle → same texts as `linkCardParent` for that case). Then, if requested `columnId === 'ready'` and any accepted parent is open, demote to `todo` before persist (**no** dispatcher wake). `ready` with only closed parents stays `ready` and wakes as today.
   - **Key absent** (`!('tenant' in input)`): inherit — walk the **accepted** `parentIds` in order; use the first parent whose `tenant` is a non-empty string; if none, omit `tenant` on the new card.
   - **Key present**: value MUST be `null` or a `string`. Any other type (including `undefined` with the key present) → `Invalid apply wire`. Then: `null`, `''`, or whitespace-only → omit on card (no inherit); any other string → store verbatim (no inherit).
3. **Edit**: extend living `UpdateCardInput` / guest edit with optional `tenant?: string | null`.
   - Key absent → leave `card.tenant` unchanged (title/description edits must not wipe tenant).
   - Key present: value MUST be `null` or `string` (otherwise `Invalid apply wire`); `null` / `''` / whitespace-only → omit; other string → store verbatim.
   - `CardUpdatedField` becomes `'title' | 'description' | 'priority' | 'tenant'`; tenant-only edits append `card.updated` with `changedFields` including `tenant` after living fields.
   - Detail UI gains a tenant text field. Create form stays title-only (human create without parents → no tenant unless later edited).
4. **Filter model**: `BoardFilters.tenant?: string` where `''` is the active “Без тенанта” filter and a non-empty string is **exact** match on `card.tenant` (no `toLowerCase`, no trim). `SetBoardFiltersInput.tenant?: string | null` — `null` clears the filter key; omitted key is a partial patch (preserves stored tenant filter); `''` sets Без тенанта; non-empty sets exact match (verbatim). Whitespace-only filter strings are stored verbatim and match only `card.tenant === that string` (no card can hold whitespace-only tenant, so the visible set is empty until cleared). Canonical filter key order: `search`, `assigneeProjectId`, `showArchived`, `tenant`. Store: `tenant` allowed as `''` or any non-empty string; non-string → `Invalid board payload in storage`. Alone, `filters: { tenant: '' }` is a valid active filters object (do **not** apply the living `search !== ''` rule to `tenant`).
5. **Filter UI**: one `mountSelect` after assignee controls inside `div.board-filters-tenant`, label `Filter by tenant`, placeholder when unset `All tenants`, clear button label `Clear tenant` (same pattern as Clear assignee). Fixed option `{ id: NO_TENANT_FILTER_OPTION_ID, label: 'Без тенанта' }` where `NO_TENANT_FILTER_OPTION_ID` is the exported constant `__no_tenant__` (SDK Enter ignores falsy `activeId`, so option id cannot be `''`). Selecting it sets `filters.tenant` to `''`; when `filters.tenant === ''`, select value is that constant. Card create/update rejects that exact string with `Tenant label is reserved`. Additional options = distinct non-empty `tenant` values from **all** `board.tasks` on the selected board (including archived and cards hidden by other filters), in `board.tasks` array order, first-seen. If `filters.tenant` is a non-empty string absent from current cards, that value remains as a selected option (filter is not auto-cleared). Busy/error owner key: `tenant`. English “No tenant” is **not** UI copy — only a domain synonym for value `''` in English-language specs. Board text search still matches title/description only (not `tenant`).
6. **Plugin / show**: `kanban_create` — omit `tenant` → inherit; send `""` or `null` → explicit empty (no inherit); send non-empty string → that label; optional `parentIds` array forwarded. Show JSON (`GET /v1/cards/:id` and `kanban_show`) includes `tenant` only when present on the card; omits the key when absent; `parents[]` entries do **not** carry `tenant`. No new tool solely for tenant.
7. **Triage decompose**: explicit non-change — child creates omit `tenant` and `parentIds`; later `linkCardParent` does not inherit.
8. **No length / alphabet cap** on tenant strings (recommend only; do not install).

## Alternatives Considered

### Alternative A: Domain tenant on card + BoardFilters.tenant + create inheritance (chosen)

- **Approach**: Optional `tenant` on `TaskCard`; extend filters and `matchesBoardFilters`; create inherits from ordered `parentIds` unless `tenant` is explicit; edit via `updateCard`; filter select on both surfaces; service/plugin wire.
- **Pros**: Matches queue; reuses slice-7 filter persistence and slice-8 parent order; sole-writer; multi-board isolation.
- **Cons**: Create gains `parentIds` validation previously only on `linkCardParent`; filter option list is derived, not a registry.
- **Why it won**: Satisfies queue + locked slice 7/8 obligations without a second SoT or silent defaults.

### Alternative B: Tenant only as a filter dimension without card field / inheritance

- **Approach**: Filter tags computed externally or only set on create without inheritance.
- **Pros**: Smaller create path.
- **Cons**: Contradicts queue inheritance and “card has optional tenant label”.
- **Why not chosen**: Breaks entry 22.

### Alternative C: Separate `setCardTenant` command and event kind

- **Approach**: New apply type + `card.tenant_set` event; leave `updateCard` unchanged.
- **Pros**: Narrower edit surface.
- **Cons**: Extra APPLY_TYPES growth; human edit already goes through `updateCard`; queue does not ask for a new event kind.
- **Why not chosen**: Prefer extending living edit; filters stay event-free.

## Agreed Approach

Alternative A. Optional verbatim tenant on the card (omit when empty). `BoardFilters.tenant` with `''` = Без тенанта and `null` clear on input. Create inherits from the first non-empty parent tenant in passed `parentIds` order unless `tenant` is explicit. Inheritance is create-time only. Filter select on panel and page; plugin create/show carry the field. Service remains the only writer. Idempotent replay ignores new `tenant`/`parentIds`.

## Key Decisions

- Field name is `tenant` on card, filters, wire, and plugin (not `tenantId` / `label`).
- Card omits empty tenant; filter uses `tenant: ''` for UI label `Без тенанта`.
- Create: key absent → inherit; key present with `null`/string only; whitespace-only → omit; `parentIds` on create both drive inheritance and, when non-empty, are stored under living link invariants.
- Inheritance never runs on link/unlink/update.
- `updateCard`: key absent → preserve; key present → set or clear (same empty rules as create).
- Predicate `matchesTenantFilter` AND-composed into `matchesBoardFilters` (exact string equality).
- Store allows `tenant` inside `filters` (including `''`) and on tasks (non-empty only); unknown filter keys still throw.
- Task canonical key: `tenant` after `attachments`.
- No new manifest capability; no new APPLY_TYPES entry (`setBoardFilters` / `createCard` / `updateCard` only).
- Replay create ignores `tenant`/`parentIds` on the request.
- No tenant length limit installed (recommendation only).
- Downstream: slice 23+ preserve `tenant` on cards; decompose/swarm creates may pass `parentIds`/`tenant` when they want inheritance or an override.

## Open Questions

None. Queue entry 22, slice-7 tenant extension notes, and slice-8 parent-order ownership are decided above.
