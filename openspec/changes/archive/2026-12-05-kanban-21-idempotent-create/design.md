## Context

Slices 1–20 delivered columns through attachments. Create still always allocates a new card id. Agents that retry `kanban_create` after a timeout get duplicates. Queue §21 adds an optional per-board idempotency key on create.

Living baseline after slice 20: sole writer = host service; guests `POST /v1/apply` with `boardSlug`; plugin `kanban_create` wires `{ title, columnId }`; `wireCommand` always calls `newId()` for create; success apply always `writeDocument` + emit + possible dispatcher wake; `APPLY_TYPES` length **30**; store whitelist drops unknown board fields; decompose early-return no-op exists for “children already created” (with `notice`).

Constraints: no hardcodes / implicit defaults / unapproved length caps; foreign dirty never staged; guests only via host service + `boardSlug`; human UI omits the key; plugin must accept it.

## Goals / Non-Goals

**Goals:**
- Optional `idempotencyKey` on create (domain, service wire, plugin).
- Per-board durable map key → card id with store round-trip.
- First keyed create creates once; replay returns the same current card id without a second card, write, emit, or wake.
- Top-level `cardId` on every successful create response.
- Guest create form unchanged (title-only); both surfaces keep working.
- `deleteCard` clears map entries for the deleted id.

**Non-Goals:**
- Guest UI field for the key; length/alphabet caps; new apply type; new event kind for hits; new manifest capabilities; changing decompose’s children-already-created gate; push/PR/worktree.

## Decisions

### 1. Early service replay before `newId` / write tail

Living apply always wires `newId()` then `applyBoardCommand` then write/emit/wake. Replay MUST short-circuit **inside** `enqueue`, after living board resolution, **before** `wireCommand` / `options.newId()` / `options.nowIso()`, and **before** the shared write/emit/wake tail — same structural early `return` as decompose’s children-already-created path, but **without** `notice`.

```
POST /v1/apply { boardSlug, command: { type: 'createCard', input } }
  → mutex / openCatalog
  → living boardSlug empty → 400 boardSlug is required
  → missing catalog → living 404
  → unknown/archived board → 404 Board not found: <slug>
  → reject guest id/nowIso (living Invalid apply wire)
  → normalize key:
       missing | null | string empty after trim → absent
       other non-string → 400 Invalid apply wire
       else trimmedKey (case preserved; Ab ≠ ab)
  → empty trimmed title → Card title is required (board/map unchanged)
  → unknown columnId → Unknown column: <columnId> (board/map unchanged)
  → if key present AND map[trimmedKey] exists in tasks:
       200 boardDocumentResponse(target) + cardId=map value
       (full journal in events; no notice; no write; no emit; no wake;
        no nowIso(); no newId(); do not call createCard)
  → else (absent key | miss | stale map id not in tasks):
       wireCommand: newId + nowIso + title + columnId + optional trimmedKey
       applyBoardCommand → on success writeDocument once (card + updated map
         in the same BoardState; stale entry for this key replaced by new id)
       emit; wake if new card is ready
       200 boardDocumentResponse + cardId = created id
```

Domain still exposes replay for pure tests: when `applyBoardCommand` sees a keyed hit, it returns `{ board, events: [] }` **without** calling mutating `createCard` and **without** appending `card.created`. That empty `events` is a **command delta** — HTTP MUST NOT substitute it for the catalog journal. Service hit path SHOULD return via `boardDocumentResponse(loadedEntry)` plus `cardId` and may skip `applyBoardCommand` entirely.

On a miss (including stale), `applyBoardCommand` / `createCard` inserts the card and sets `idempotencyKeys` on the returned board so `trimmedKey → newId` in the **same** document that `writeDocument` persists. Create failure throws before write; loaded map (including a stale entry) stays unchanged. Unkeyed create and every other command MUST leave an existing map intact (serialize whitelist preserves it; empty map property is omitted, not wiped into a destructive clear of unrelated keys).

### 2. Map on BoardState, null-prototype, store whitelist

- Field: `idempotencyKeys?: Readonly<Record<string, string>>` on the board document for that slug.
- Runtime: `Object.create(null)` (or equivalent own-key-only structure).
- Serialize: omit when absent/empty; JSON object of own string→string pairs.
- Deserialize: absent → undefined; valid object → null-prototype map; array/non-object/non-string values → `Invalid board payload in storage`.
- Never store the key on `TaskCard` (task unknown keys are stripped).
- Every other command’s serialize path must keep the map (extend the living board field whitelist). Create without a key must not clear or rewrite unrelated map entries.

### 3. Validation order

1. Living boardSlug / catalog / board-not-found (including archived) — win over title/key errors.
2. Forbidden guest `id`/`nowIso` / other non-string key → `Invalid apply wire`.
3. Empty trimmed title → `Card title is required`.
4. Unknown column → `Unknown column: <columnId>`.
5. Key lookup when present (hit vs miss/stale).
6. Create + record mapping in one successful board, or replay return.

“Title differs” (queue) means another **non-empty** title. Blank title never reaches lookup. A different **known** `columnId` on a hit does not move the card and is not an error. Returned card is the **current** card (later edits kept), not a snapshot of the first create response. `cardId` is the map value (or the new id) — never “whatever is `tasks[0]`”.

### 4. Response `cardId`

Every successful create (unkeyed, first keyed, replay) includes top-level `cardId`. Plugin success content MUST include that value (and MUST NOT receive a `notice` that would replace the body). Guests that ignore the field keep working.

### 5. Delete reclaim

`deleteCard` strips map entries whose value equals the deleted card id and keeps remaining entries on the same board written by that apply. Bulk delete already applies `deleteCard` per id. After reclaim, the same key creates a new card with a new id.

### 6. Guest UI omit / plugin accept

- `onCreateCard(columnId, title)` and the form stay as today.
- `kanban_create` schema adds optional `idempotencyKey`; do not call `.trim()` on non-strings; omit when null/blank; forward trimmed string when set.
- Internal decompose child creates omit the key.

### 7. Alternatives considered

- Header-only Idempotency-Key → rejected (breaks shared JSON apply; needs second SoT or volatile memory).
- Form field for humans → rejected (goals allow omit; agents use plugin).
- Length 128 allow-list → recommended only; **not installed** (unapproved limit).

## Risks / Trade-offs

- [Map grows without a length cap] → Recommend a capped key length later; do not install until approved. Ops can delete cards to reclaim keys.
- [Prototype-polluting key names] → Null-prototype map + own-key serialize/deserialize.
- [Stale map entry after manual document edit] → Treat as miss; successful create replaces with new id; failed create leaves map unchanged; never return the stale id as `cardId`.
- [Forgetting store whitelist] → Round-trip tests; any save would wipe keys and break retries — covered by persistence specs/tests.
- [Calling `createCard` on replay] → Would append `card.created` and risk wake/auto-decompose — forbidden; early return + empty domain delta.
- [HTTP events = domain delta `[]`] → Would wipe the guest journal — forbidden; HTTP uses full catalog journal via `boardDocumentResponse`.

## Migration Plan

Additive. Existing boards lack `idempotencyKeys` (deserialize as absent). No catalog rename. Rollback = remove the optional field and replay branch; unkeyed create behavior remains.

## Open Questions

None.
