## Why

Agents retry create after timeouts and need the same card back instead of a duplicate. Queue entry 21 adds an optional per-board idempotency key on create: first call creates and returns the id; later calls with the same key return that card and do not create a second one, even when the non-empty title differs. Guests keep creating through the host service with `boardSlug`; the plugin accepts the key; the human create form omits it.

## What Changes

**Optional idempotency key on create**
- From: Every `createCard` allocates a new id; `kanban_create` and guest wire accept only `{ title, columnId }` (plus required `boardSlug` on the HTTP body); no per-board key map; success body has no dedicated `cardId` field; apply always writes/emits after `applyBoardCommand`.
- To: Optional `idempotencyKey` on create wire/domain/plugin. Per-board `idempotencyKeys` map on `BoardState` only (not on the task), round-tripped by the store (omit when absent/empty; null-prototype own string→string entries; invalid shape → `Invalid board payload in storage`). Missing/`null`/string empty after `trim()` = absent key (ordinary create, new id every time). Any other non-string key → `400` `Invalid apply wire` before domain. Present keys compare after `trim()` with case kept (`Ab` ≠ `ab`); no length or alphabet cap. Every successful `createCard` (unkeyed, first keyed, replay) returns HTTP 200 with top-level `cardId`. First keyed create records `trimmedKey → cardId` only after success, writes the catalog, emits, and wakes claim+stale when the new card is in `ready`. Replay is an early mutex return **before** `wireCommand`/`newId()` and **before** the shared write/emit/wake tail: body carries current `slug`/`name`/`description`/`archived`/`board`/full `events` journal plus `cardId`, **no** `notice`, unchanged catalog bytes. Domain replay outcome is `{ board, events: [] }` with no new `card.created` (and `createCard` is not invoked on a hit). Empty trimmed title still → `Card title is required`; unknown `columnId` → `Unknown column: <columnId>`; both run before key lookup and leave board/map unchanged. Different non-empty title or different known column on a hit does not mutate the stored card and is not an error; the returned card is the **current** card (including later edits). Stale map id missing from `tasks` = miss (do not return that id); successful create replaces the entry; failed create leaves the loaded map unchanged. `deleteCard` (including each bulk-delete apply) clears map entries for the deleted id so a later keyed create gets a **new** id. Guest UI stays title-only. Plugin accepts optional `idempotencyKey`, omits when absent/blank, forwards trimmed when present, and cites returned `cardId`. Internal triage decompose child creates omit the key; the living children-already-created gate is unchanged. Replay MUST NOT re-trigger auto-decompose.
- Reason: Queue §21 + locked brainstorm (UI omit, plugin accept, early no-write replay, explicit `cardId`, delete reclaim).
- Impact: Non-breaking additive; dual-surface human UX unchanged; service + plugin + domain + store + tests.

## Capabilities

### New Capabilities

None. Idempotent create extends existing create/service/plugin contracts rather than a standalone user-facing capability.

### Modified Capabilities

- `card-creation`: Optional `idempotencyKey`; per-board map; first vs replay; top-level `cardId` on every successful create; guest form omits the key; unkeyed create preserves the map; title/column gates before lookup; replay returns current card; internal decompose child creates omit the key; a replay whose journal contains historical `card.created` does not re-trigger auto-decompose.
- `board-persistence`: Persist/omit `idempotencyKeys` on the board (never on the task); null-prototype own-key map; invalid shape → `Invalid board payload in storage`; `deleteCard` clears entries for the deleted id; create without a key must not drop the map.
- `board-service`: Create apply resolves keyed replay inside the mutex before `wireCommand`/`newId()` and before write/emit/wake; replay = 200 with full journal + `cardId`, no `notice`, no write, no emit; non-string key → `Invalid apply wire`; success body includes `cardId` for every createCard.
- `agent-board-tools`: `kanban_create` accepts optional `idempotencyKey` (no longer limited to boardSlug/title/columnId alone) and cites returned `cardId` in success content.
- `multi-board`: Keys are boardSlug-scoped; same string on another board creates separately; cross-board create rules unchanged.
- `board-dispatcher`: A create that inserts a new card into `ready` still wakes claim+stale; a replay MUST NOT wake.
- `board-columns`: Explicit non-change to interactive inventory — no new create-form control for the key.
- `live-board`: Explicit non-change — replay does not emit `board-changed`; first create still does.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/plugin`, tests; rebuild `service/main.js`, `plugin/index.js` (panel bundles only if a rebuild is otherwise required — human form unchanged).
- Slice lineage: 02 create, 09 journal, 11 sole writer, 15 multi-board, 17 decompose early no-op return pattern (without `notice`), 18 dispatcher wake, 19 delete reclaim.
- Non-goals: guest form key field; length/alphabet cap on keys; new apply command type; new event kind for hits; new manifest capabilities; foreign dirty staging; push/PR/worktree.
