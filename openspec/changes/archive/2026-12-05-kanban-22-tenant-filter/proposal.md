## Why

Hermes boards partition work by tenant. Queue entry 22 adds an optional tenant label on each card and a board filter for that label, including a first-class empty value «без тенанта». New cards without an explicit label inherit the first non-empty parent tenant in the order parents are passed. Explicit empty or non-empty labels override inheritance. The filter combines with search, assignee, and archive, stays per board, and writes only through the host service.

## What Changes

**Optional tenant on card + create inheritance**
- From: `TaskCard` has no tenant; `CreateCardInput` has no `tenant`/`parentIds`; create never inherits labels; `updateCard` cannot set a tenant; show JSON has no `tenant`; `CardUpdatedField` is only title/description/priority.
- To: Optional `TaskCard.tenant` — non-empty strings stored verbatim (no trim); `null` / `''` / whitespace-only omit the key. Canonical task tail: `…, parentIds, triageDecomposedChildIds, scheduledAtIso, dispatchFailureCount, attachments, tenant` (each key only when present). Create accepts optional `tenant` (`null`|string; key absent → inherit) and optional `parentIds`. Before insert, validate the full `parentIds` list in array order with living link messages (first missing id → `Card not found: <id>`; blank/duplicate/self/cycle same texts as `linkCardParent`); empty `[]` = absent. Inheritance walks only the accepted list for the first parent with non-empty `tenant` and runs **only in `createCard`** when the `tenant` key is absent. Key present with `null`/`''`/whitespace-only → omit on card, no inherit; other string → verbatim. Non-null/non-string `tenant` → `Invalid apply wire` (create path only when not a keyed replay hit). Keyed **replay** returns the existing `cardId` and does **not** read or validate request `tenant`/`parentIds`. `ready` + open parents demotes to `todo` **before** persist and MUST NOT wake the dispatcher; `ready` with only closed parents stays `ready` and wakes as today. `updateCard`: key absent preserves tenant; key present uses the same clear/set rules; tenant-only change appends `card.updated` with `changedFields` including `tenant` after living fields (`title`, `description`, `priority`, `tenant`). Plugin create/show carry the field; human create form stays title-only; detail UI edits tenant. Triage decompose child creates stay without `tenant`/`parentIds` (explicit non-change); later `linkCardParent` does not inherit.
- Reason: Queue §22 + slice-8 parent-order ownership + slice-21 replay.
- Impact: Non-breaking additive; both surfaces; service/plugin/domain/store/tests.

**Tenant filter on BoardFilters**
- From: `BoardFilters` = search / assignee / showArchived only; unrecognized filter keys throw; no tenant control; empty-board scenarios count three filter controls.
- To: `BoardFilters.tenant?: string` where `''` is active «Без тенанта» and alone keeps the `filters` object (do **not** apply living `search !== ''` omission to `tenant`); non-empty is exact match (`===`, no case fold, no trim); whitespace-only filter stored verbatim and matches no card; string equal to `NO_TENANT_FILTER_OPTION_ID` (`__no_tenant__`) is rejected with `Tenant label is reserved` (never stored as filter or card tenant). `SetBoardFiltersInput.tenant` — `null` clears; omitted key is a partial patch. `matchesTenantFilter` joins the living predicate pipeline. Store allows `tenant` including `''`. UI: `mountSelect` in `div.board-filters-tenant` after assignee (before archived), label `Filter by tenant`, placeholder `All tenants`, clear `Clear tenant`, busy/error owner `tenant` (joined with living filter errors); fixed option `{ id: NO_TENANT_FILTER_OPTION_ID, label: 'Без тенанта' }` maps to domain `tenant: ''` (SDK Enter cannot pick id `''`); other options = distinct non-empty tenants from all `board.tasks` (archived + hidden included), `tasks` array order, first-seen; orphan selected value stays. Empty-board filter section gains this fourth control. Search still matches title/description only (not `tenant`).
- Reason: Queue §22 + slice-7 extension note (`null` clear because `''` is meaningful).
- Impact: Non-breaking additive; filter persistence still on the board document.

## Capabilities

### New Capabilities

None. Tenant label and filter extend living card, filter, create, edit, store, service, and plugin contracts.

### Modified Capabilities

- `board-filters`: Add `tenant` to filters / input / parse-serialize / `matchesBoardFilters`; UI select + clear; `''` stays active; combine with living filters; per-board scope; bulk visibility unchanged; search does not match tenant text.
- `card-creation`: Optional `tenant` and `parentIds`; inherit vs explicit; create-time-only inheritance; parent validation before insert; ready+open-parents demotion without wake; replay ignores tenant/parentIds; guest form omits tenant; empty-board filter section gains the tenant select.
- `card-editing`: Optional `tenant` on update (absent preserves); `CardUpdatedField` gains `tenant`; detail field on both surfaces.
- `card-dependencies`: Create may set initial `parentIds` with living link invariants; link/unlink do not recompute tenant; canonical task key list inserts `tenant` after `attachments`.
- `board-persistence`: Persist/omit card `tenant` and filter `tenant` (including `''`); parse rejects empty/whitespace/non-string card tenant; canonical order after `attachments`.
- `board-service`: Apply wire accepts create/update/filter tenant fields; invalid create/update tenant types → `Invalid apply wire` on non-replay paths; show JSON includes `tenant` only when present on the card (not on `parents[]` entries); sole writer unchanged.
- `agent-board-tools`: `kanban_create` optional `tenant`/`parentIds` (omit tenant → inherit; `""`/`null` → explicit empty); `kanban_show` includes `tenant` when present.
- `multi-board`: Tenant filter and labels stay boardSlug-scoped; foreign board cards stay invisible.
- `board-dispatcher`: Demoted ready→todo create does not wake; closed-parents ready still wakes; replay never wakes.
- `triage-orchestration`: Explicit non-change — decompose children omit `tenant`/`parentIds`; link does not inherit.
- `board-columns`: Explicit non-change to column inventory; filter bar gains one control.
- `live-board`: Explicit non-change — `setBoardFilters` still appends no events; create/update emit per living rules (including `tenant` in `changedFields` when it changes).

## Impact

- `src/domain`, `src/store`, `src/ui` (boardFilters, surfaceRenderer, card detail), `src/service`, `src/plugin`, tests; rebuild panel bundles, `service/main.js`, `plugin/index.js`.
- Slice lineage: 07 filter extension, 08 parent order, 09 view-state filters, 11 sole writer, 15 multi-board, 17 decompose non-inherit, 19 visible∩selected, 21 replay ignore.
- Non-goals: new APPLY_TYPES; new event kind; tenant length/alphabet cap; new manifest capability; foreign dirty staging; push/PR/worktree.
