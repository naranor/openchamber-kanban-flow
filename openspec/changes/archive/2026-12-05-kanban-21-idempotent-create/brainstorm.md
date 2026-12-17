## Design Summary

Slice 21 (`kanban-21-idempotent-create`) adds an **optional idempotency key** on card create. The key is unique **per board**. The first create that carries a given key creates the card and returns its id. A later create on the **same board** with the **same key** returns that same card and does **not** create a second card, even when the new **non-empty** title (or a different **known** column) differs from the stored card. A create with the key absent, `null`, or blank after `trim()` behaves exactly like today’s create (new card every time). Another board does not see the key.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 21. Locked obligations from earlier slices:

- **02 / card-creation**: create still requires a non-empty trimmed title and a known `columnId` on **every** create request (first and replay). Guest wire remains `{ title, columnId }` plus the new optional `idempotencyKey`; service still supplies `id` and `nowIso` only when it actually creates; guests never send card `id` or `nowIso`.
- **09**: first create for a key appends `card.created` as today. A replay hit appends **no** event, performs **no** catalog write, and emits **no** `kanban-flow.board-changed` (same no-op pattern as living `decomposeTriageCard` when children already exist).
- **11**: sole writer = host service. Guests use `host.serviceRequest` + `boardSlug`. Plugin discovers via listen + Bearer and applies the same create wire.
- **15**: keys are scoped to one board document inside the catalog. Same string on another slug is a different key space. Create still requires non-empty `boardSlug` and targets that active board.
- **17**: internal triage decompose children continue to call domain create **without** an idempotency key (fresh ids). Decompose’s existing “children already created” gate is unrelated and unchanged. A replay create MUST NOT re-trigger auto-decompose (no second `card.created`).
- **18**: a **first** create that lands a card in `ready` still wakes claim+stale. A **replay** create MUST NOT wake the dispatcher.

**Intentional product clarifications** (queue leaves these open; this slice locks them):

1. **Guest UI does not expose the key.** The column `+` form stays title-only. Humans omit the key; agents and the plugin supply it when they need retries. Wire and domain still accept the optional key so tests or a later UI can send it without a second protocol.
2. **Plugin `kanban_create` MUST accept the optional key** and forward it on apply. Living “only `{ boardSlug, title, columnId }`” is extended — the tool is no longer limited to those three fields alone.
3. **Replay returns the current card**, not a frozen snapshot of the first create. Later edits, moves, comments, etc. remain. Request title/column on a hit are ignored for mutation (no merge, no overwrite, no conflict error) once title/column have passed the living validation gates.
4. **Blank / null key = absent key.** After `trim()`, empty string is “no key”. `null` and missing field are “no key”. Any other non-string value → `400` with exact message `Invalid apply wire` before domain.
5. **Key uniqueness is per board document**, not global across the catalog and not per column.
6. **Persistence:** each board’s `BoardState` may hold `idempotencyKeys` (trimmed key → card id). Keys survive reload because **this slice extends** `serializeBoardState` / `deserializeBoardState`. Keys are **not** stored on the task card (unknown task fields are stripped today).
7. **Delete reclaim (slice decision, not stated in queue §21):** `deleteCard` removes every map entry on that board whose value equals the deleted card id. A later create with the same key creates a **new** card with a **new** id and one new `card.created`. The old id is not resurrected. Failed creates never occupy a key.

**Non-normative recommendation (not installed):** a length cap on idempotency keys (e.g. 128) would bound board JSON growth. Queue states no number. This slice does **not** encode a length limit. Approve existence and size before any cap lands in code or specs.

## Alternatives Considered

### Alternative A: Domain-owned key map on the board + service/plugin wire (chosen)

- **Approach**: Extend create input with optional `idempotencyKey`. Board state holds a null-prototype map key → card id. Service resolves replay **inside the existing apply mutex before `newId()`**. Domain/`applyBoardCommand` expose an explicit replay outcome (`events: []`, same board). Guest UI omits the field; plugin forwards the key; HTTP success always includes top-level `cardId`.
- **Pros**: Matches queue; multi-board isolation; sole-writer; durable across reload; agents get safe retries.
- **Cons**: Store serialize/deserialize must grow; delete must clear mappings; apply path gains a create branch.
- **Why it won**: Satisfies queue + living architecture without a second SoT or header-only side channel.

### Alternative B: HTTP Idempotency-Key header only

- **Approach**: Service reads a header; domain stays unaware; map in memory or a sidecar file.
- **Pros**: Smaller domain signature.
- **Cons**: Breaks the shared JSON apply body; in-memory dies on restart; sidecar is a second SoT.
- **Why not chosen**: Conflicts with living apply body and slice-11 single JSON catalog.

### Alternative C: Expose the key in the guest create form

- **Approach**: Add an idempotency field next to Title on every column form.
- **Pros**: Humans could retry creates manually.
- **Cons**: Human create never needed a key; clutter; agents already have the plugin.
- **Why not chosen**: Explicit decision — human UI omits the key; agent/plugin carries it.

## Agreed Approach

Alternative A. Optional trimmed `idempotencyKey` on create (domain, service wire, plugin). Per-board map on `BoardState`, round-tripped by the store. First call creates, records the mapping, writes the catalog, emits, and may wake. Later call with the same key is a decompose-style no-op: HTTP 200, same document bytes, no emit, no wake, top-level `cardId` of the existing card. Guest form does not show the field. Internal decompose creates omit the key.

## Key Decisions

### Wire and domain shapes

- Guest / plugin apply input for create: `{ title, columnId, idempotencyKey? }`. Still forbidden on the wire: guest-supplied `id`, `nowIso` (living `Invalid apply wire`).
- Domain `CreateCardInput` gains optional `idempotencyKey?: string` alongside `id`, `title`, `columnId`, `nowIso`.
- `applyBoardCommand` for `createCard` MUST detect a replay hit and return `{ board, events: [] }` without inventing `card.created`. A first create keeps today’s `card.created` + stamped `seq`.
- Service success body for **every** `createCard` apply (first and replay) MUST include top-level `cardId` (string) naming the created or existing card. Fresh create without a key also returns `cardId`. Plugin success content MUST cite that `cardId`. Replay MUST NOT set `notice`.
- `APPLY_TYPES` length stays **30** (no new command type).

### Service apply path (mutex, before `newId`)

Inside the existing serial `enqueue` mutex, for `type === 'createCard'`:

1. Resolve active board by `boardSlug` (living 400/404 rules unchanged).
2. Normalize key: missing / `null` / `""` after trim → absent. Other non-string → `400 Invalid apply wire`.
3. Validate living create gates that do not need a new id: non-empty trimmed `title`; known `columnId`. Failures use living exact messages; board unchanged; key map untouched.
4. If key present: look up `board.idempotencyKeys[trimmedKey]` on a null-prototype map (own keys only; never inherit `__proto__` / `constructor` / `prototype`).
   - **Hit** (mapped id exists in `board.tasks`): return 200 with current `board`/`events`, `cardId` = mapped id. **No** `newId()`, **no** `writeDocument`, **no** emit, **no** dispatcher wake.
   - **Stale map** (mapped id missing from `tasks`): treat as miss for creation. Do **not** mutate the in-memory board yet. Proceed to create; on **successful** create, the next board drops the stale entry and sets `trimmedKey → newId`. On create failure, the board (including the stale entry) stays exactly as loaded.
   - **Miss**: call `newId()` + `nowIso`, run domain create, record mapping, write catalog, emit, wake if new card is `ready`.
5. If key absent: ordinary create (`newId`, write, emit, wake rules unchanged). Ordinary create MUST leave any existing `idempotencyKeys` map untouched.

### Key string rules (when present and non-blank after trim)

- Comparison is exact after `trim()` — **no** case folding (`Ab` ≠ `ab`).
- Any non-empty trimmed JavaScript string is allowed (opaque client token). **No** character allow-list and **no** length cap in this slice (see recommendation above).
- Storage MUST use a null-prototype object (or equivalent own-key-only structure) so keys named `__proto__`, `constructor`, or `prototype` cannot poison the prototype chain. Serialize as a plain JSON object of string→string own entries; deserialize into a null-prototype map. Reject non-object / array / non-string values with living `Invalid board payload in storage`.

### Replay semantics (product meaning)

- Replay returns the **current** card for that id (including edits after the first create).
- Different non-empty title or different known `columnId` on the request does not change the stored card and does not error.
- Unknown `columnId` or empty title still reject before lookup (living messages). “Title differs” in the queue means another non-empty title, not a blank title.

### Delete and multi-board

- `deleteCard` (including each successful bulk-delete apply) removes every map entry on that board whose value equals the deleted card id.
- After delete, the same key on a later create allocates a new id and appends one `card.created`.
- Cross-board: board B never reads board A’s map.
- Archived boards stay unreachable for create (living 404).

### Store round-trip

- `BoardState.idempotencyKeys?: Readonly<Record<string, string>>` (logical); runtime map is null-prototype.
- Serialize: omit the property when empty / absent; when present, write only own string→string entries.
- Deserialize: absent → no map; present valid object → null-prototype map; invalid shape → `Invalid board payload in storage`.
- Every other command’s serialize path MUST preserve the map (whitelist update in this slice). Create without a key MUST NOT drop the map.

### Surfaces and tools

- **Guest UI:** no idempotency control on the create form; `onCreateCard(columnId, title)` stays as today.
- **Plugin:** `kanban_create` adds optional `idempotencyKey`; omits the field when absent/blank; forwards trimmed value when present; keeps living local checks for empty title / unknown column / empty `boardSlug` before HTTP.
- **Both panel and page:** human behavior unchanged; no new manifest capability.

### Events and dispatcher

- First create: `card.created` as today; wake when new card is `ready`.
- Replay: zero new events; no write; no emit; no wake.
- No new event kind for an idempotent hit.

### Tests (contract anchors)

- Domain / applyBoardCommand: absent key; null/blank key; first key create records map; second create same key same board → same `cardId`, same task count, `events: []`; different non-empty title on replay leaves stored title; different known column on replay leaves stored column; empty title still fails; unknown column still fails; other board same key creates separately; delete clears mapping so the next keyed create gets a **new** id; stale map entry + successful create replaces mapping; failed create leaves stale entry untouched; ordinary unkeyed create preserves an existing map.
- Store: round-trip `idempotencyKeys`; invalid payload rejected; omit when empty.
- Service: wire with key; replay 200 without growing events, without emit, without wake; top-level `cardId` on first and replay; guest still cannot send `id`/`nowIso`; non-string key → `Invalid apply wire`.
- Plugin: optional key accepted and forwarded; omit when absent; success content contains returned `cardId`.
- UI: form still title-only (no key control).

## Open Questions

None. Queue §21 plus the UI-omit / plugin-accept / `cardId` response / delete-reclaim / no-length-cap decisions are locked above.
