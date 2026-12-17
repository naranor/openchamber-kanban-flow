## Why

Queue slice 27 closes the Hermes hotspot loop: agents and humans can mark file paths in comments, see them distinctly on cards, and spawn a single shared triage follow-up when the same path appears on two or more cards. Without a typed prefix, path marker, threshold, and idempotent file-card apply, hotspots are invisible and duplicate triage cards would fragment work.

## What Changes

**Hotspot comment recognition**
- From: All comments render identically; path text in comments has no product behavior.
- To: Comment `text` starting with exact `hotspot:` and non-blank path suffix is a hotspot; path is suffix as stored; equality is exact string match (case-sensitive, no normalize). UI marks hotspots with `card-comment-hotspot` and `data-testid="hotspot-comment"`. Domain exports parse/count helpers; no new `CardComment` fields.
- Reason: Queue §27 separate marking and text path comparison.
- Impact: Additive display and helpers; storage unchanged.

**Board-wide threshold and action**
- From: No follow-up action from comments.
- To: On selected board, count hotspot paths across all cards; when count ≥ 2, each card with a hotspot for that path shows «завести карточку на файл» (`data-testid="hotspot-file-action"`). Ordinary comments never show the action.
- Reason: Queue two-or-more same path.
- Impact: Detail UI only when threshold met.

**ensureHotspotFileCard composite apply**
- From: `APPLY_TYPES` length 35; no hotspot file-card wire.
- To: Add `ensureHotspotFileCard` (36 types). Input `{ path: string }` verbatim. Idempotent: existing card with `title === path` and `description === path` → HTTP 200 + `cardId`, no write/emit. Else one triage create + description update, `idempotencyKey` `hotspot-file:` + path, one write + emit + `cardId`. Guest success opens detail for returned id.
- Reason: One card per path; repeat opens existing.
- Impact: New composite branch; tests update 35→36.

**Lineage preserve**
- From: Comments append without dropping tenant/skills/model/goal/pr fields.
- To: Same on `addComment` / `addAgentComment`; file card does not set lineage fields unless user edits later.
- Reason: Slices 22–26 contract.
- Impact: Non-breaking restatement + regression tests.

## Capabilities

### New Capabilities

- `hotspot-comments`: Prefix parse rules, board-wide counting, threshold actions, UI markers and button, `ensureHotspotFileCard` guest handler and service composite, idempotent file card contract, CSS hooks.

### Modified Capabilities

- `card-comments`: Hotspot visual distinction; action gated by threshold; comment append still preserves lineage fields.
- `board-service`: `APPLY_TYPES` 36; composite `ensureHotspotFileCard` expand; idempotent no-write response with `cardId`.
- `card-creation`: Idempotent create path for hotspot file cards via composite + `hotspot-file:` key.
- `card-editing`: File card description set in expand second step (`priorityText ''`).
- `board-persistence`: Document idempotency key `hotspot-file:<path>` behavior aligned with living map rules (no new event kinds).
- `multi-board`: Counts and applies scoped to selected `boardSlug` document only.
- `live-board`: After successful apply, `openDetail(cardId)` on acting surface; emit refresh unchanged.

## Impact

- `src/domain` (hotspot helpers, optional expand helper), `src/service` (`hotspotWire.ts`, `app.ts` APPLY_TYPES + composite), `src/ui` (`surfaceRenderer.ts`, `boardReady.ts`), `panel/style.css`, tests; rebuild `panel/*.js`, `service/main.js`.
- Non-goals: path normalize; plugin tool; new capabilities; guest `saveBoard`.