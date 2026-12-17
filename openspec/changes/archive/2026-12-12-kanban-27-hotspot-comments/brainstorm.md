## Design Summary

Slice 27 (`kanban-27-hotspot-comments`) adds **hotspot comments** and a **board-scoped file follow-up card** action. A comment is a hotspot iff its stored `text` starts with the exact case-sensitive prefix `hotspot:` and the suffix `path` (everything after the prefix) has `path.trim() !== ''`. The **path** is the suffix string as stored (no trim on read). Path equality for counting and matching is **exact string equality** on `path` (no trim, no case fold, no filesystem normalize). Ordinary comments do not participate.

On the **selected board document only**, count hotspot comments across **all cards** (human and agent). When a path appears on **≥ 2** hotspot comments, every card that has **at least one** hotspot comment with that path shows action **«завести карточку на файл»** for that path (one button per qualifying path on that card). Confirm calls guest apply `ensureHotspotFileCard` with `{ path }` (verbatim path string). The service expands under mutex: if a card already exists with `title === path` **and** `description === path`, return HTTP 200 with top-level `cardId` and **no** document write and **no** `kanban-flow.board-changed` emit. Otherwise create **one** triage card: `createCard` in `triage` with `title = path`, `idempotencyKey = 'hotspot-file:' + path` (trim applies only to the idempotency key string per living rules; path bytes inside the key are verbatim), then `updateCard` on that id with `description = path`, `priorityText ''`; one write + one emit. Response includes `cardId`. Repeat confirm opens existing via idempotent lookup or idempotency map — never a second file card for the same path contract.

**UI:** Hotspot rows get class `card-comment-hotspot` and `data-testid="hotspot-comment"`. Action button label exactly `завести карточку на файл`, `data-testid="hotspot-file-action"`. On success, guest calls `openDetail(cardId)`. Panel and page via `SurfaceRenderer`. CSS: `.card-comment-hotspot*` and `.hotspot-file-action*` in `panel/style.css`.

**Domain:** Parse/count helpers exported from `src/domain` (no new persisted field on `CardComment`). `addComment` / `addAgentComment` keep storing `text` verbatim; they MUST continue preserving all other card fields (tenant, skills, model, modelProvider, goal*, prCompletionContract, prBoundUrl). File card is minimal triage — no invented defaults for lineage fields.

**Service:** `APPLY_TYPES` grows **35 → 36** with exactly `ensureHotspotFileCard`. Wire-only composite (same branch as triage/swarm composites, not `wireCommand`). Structural wire: `input.path` non-empty string only; reject with living `Invalid apply wire` patterns when shape wrong.

**Preserve:** Slices 22–26 fields and behaviors unchanged except additive hotspot UX and composite apply. Guest via `host.serviceRequest` + `boardSlug`; sole writer = service; `boardReady.ts` retains zero `saveBoard(`. Plugin: no new tool required; optional show awareness not mandated. No new guest capabilities.

Authoritative queue: `openspec/goals/hermes-kanban-board/queue.md` §27.

## Alternatives Considered

### Alternative A: Persist `isHotspot` on `CardComment`

- **Approach**: Parse at write time and store a boolean + normalized path on each comment.
- **Pros**: Faster UI reads.
- **Cons**: Schema migration; normalized path violates locked text equality; comment edit not in scope but would orphan flags.
- **Why not chosen**: Locked parse-on-read; no new persisted comment fields.

### Alternative B: Guest-only `createCard` from UI without composite apply

- **Approach**: UI posts raw `createCard` + `updateCard` twice from the client.
- **Pros**: Smaller service surface.
- **Cons**: Race on duplicate paths; breaks sole-writer idempotency story; two applies / two emits.
- **Why not chosen**: Queue requires one triage card and repeat opens existing; living pattern is service composite + idempotency.

### Alternative C: Parse-on-read domain + `ensureHotspotFileCard` composite (chosen)

- **Approach**: Domain helpers for parse/count/match; service composite with title+description idempotent lookup and `hotspot-file:` idempotency key; UI threshold and styling on both surfaces.
- **Pros**: Matches queue; testable; consistent with triage/swarm composites; no persistence migration.
- **Cons**: Board-wide scan on detail paint (acceptable at board sizes in tests).
- **Why it won**: Aligns with locked decisions and sole-writer apply model.

## Agreed Approach

Alternative C. Exact-prefix hotspot parse; board-wide ≥2 threshold; per-card actions; composite `ensureHotspotFileCard`; idempotent open; UI markers and Russian label; `APPLY_TYPES` 36; preserve lineage fields on comment commands.

## Key Decisions

- Prefix: exact `hotspot:` case-sensitive; path = `text.slice('hotspot:'.length)`; hotspot only when `path.trim() !== ''`.
- Equality: exact `path` string for counts, actions, title, description, and idempotency payload.
- Threshold: ≥2 hotspot comments on **current board document** (all cards).
- Existing card match: `title === path && description === path` → no write, return `cardId`.
- Create: triage column; idempotency key `hotspot-file:` + verbatim path; then update description; minimal card (no lineage defaults).
- `APPLY_TYPES` length **36**; update all living tests asserting 35.
- UI: `card-comment-hotspot`, `hotspot-comment`, `hotspot-file-action`, label `завести карточку на файл`; success → `openDetail(cardId)`.
- `boardReady` zero `saveBoard(`; no new capabilities; no plugin tool unless spec gap (none expected).

## Open Questions

None.