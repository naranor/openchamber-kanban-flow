## Design Summary

Product bug: creating a card in Ready (column-header create or `kanban_create` with `columnId: 'ready'`), assigning a project, and pressing Start fails with `Card requires triage` because `triageSpecified` gates Ready placement and `validateCardReadyToStart`. That contradicts the board goal: create-in-column means that column; Triage is recovery when work needs re-specification, not a mandatory preprocess for Ready.

Agreed product rules (user-approved 2026-12-14):

1. Ready as a whole (create into Ready, move into Ready, Start) MUST NOT require `triageSpecified`.
2. Exit from Triage is only via Specify / Decompose (raw public `moveCard` out of Triage forbidden, including cards that still carry `triageSpecified: true`).
3. Entry into Triage: (a) same-reason typed `blockCard` → Triage (living `card.blocked` + `Blocked → triage:` timeline; MUST NOT emit `card.triage_requested`); (b) explicit `requestTriage` / `kanban_request_triage`; (c) living `unblockCard` when `triageSpecified` is absent → destination `triage` (not changed by this work). No new heuristic auto-route on MODEL_FAILED / Start failure. Living dispatcher park via typed `blockCard` stays; Specify/Decompose `NO_MODEL`/`MODEL_FAILED` leave the card in Triage as today.
4. Deliver A+B in one change: remove the Ready/Start/missing-marker placement gate; add `requestTriage` + event + tool; rewrite conflicting specs (column-placement, card-move, session-start, agent-board-tools, board-persistence command count, timeline).

## Alternatives Considered

### Alternative A: Slice 1 — Ready gate only
- **Approach**: Drop `triageSpecified` checks from Ready create/move/Start and non-Triage placement; defer explicit triage request.
- **Pros**: Fastest Start fix; small diff.
- **Cons**: Explicit “model cannot execute → Triage” still missing; user asked for both.
- **Why not chosen**: User chose A+B together.

### Alternative B: Gate fix + `requestTriage` (chosen)
- **Approach**: A plus domain/wire/tool `requestTriage` with reason, event, timeline; clear `triageSpecified` on request; tighten Triage exit to Specify/Decompose only for every Triage card.
- **Pros**: Ready create/move/Start succeed without marker when other gates pass; explicit triage entry auditable via `card.triage_requested` + timeline.
- **Cons**: Larger surface (domain, events, plugin tool count, multiple specs).
- **Why not chosen**: N/A — selected.

### Alternative C: Auto-route any MODEL_FAILED / Start failure to Triage
- **Approach**: Heuristic move to Triage on host/model errors.
- **Pros**: No new tool.
- **Cons**: Noisy false positives; contradicts “explicit signal only”.
- **Why not chosen**: User rejected broad auto-route; chose explicit signal.

## Agreed Approach

**Alternative B**: one change that (1) stops treating missing `triageSpecified` as a Ready/Start/placement refusal outside Triage, and (2) adds primitive `requestTriage`, event `card.triage_requested`, timeline label, service allowlist, and plugin tool `kanban_request_triage` (15 tools).

## Key Decisions

### Placement and Ready/Start

- For cards with `columnId !== 'triage'` and without `triageSpecified`, placement MUST match the same free set as a specified leaf in that column, except living special rows that stay unchanged: `activeError` → only `triage`; `requiresReview` → only `triage`; unfinished direct children → living child rows.
- Only the missing-marker / `requiresTriage` row is removed for non-`triage` sources. The predicate name `requiresTriage` MUST no longer mean “targets = triage only” in placement docs; rewrite or drop those scenarios (including “Unspecified card cannot enter Ready”).
- Ready create / move / Start: no `triageSpecified` gate. `validateCardReadyToStart` MUST NOT check the marker.
- Public `moveCard` **into** `triage` from non-`triage` columns MAY succeed when placement allows. Only **leaving** `triage` via public `moveCard` is forbidden.
- While `columnId === 'triage'`, public placement exit targets are empty (even if `triageSpecified: true`). Specify/Decompose / internal chains remain the only exit. This replaces living raw-move from Triage to To Do for marked cards.
- Parent-close / unlink / deleteCard promotion: after the gate removal, unspecified children MAY promote into Ready when placement allows Ready (same as specified leaves). Update living “Unspecified child is not promoted” scenarios accordingly.
- `unblockCard` for cards without `triageSpecified` remains destination `triage` (block-unblock living); this change does not route unblock to Ready.
- `triageSpecified` MUST still be set by Specify/Decompose on exit from Triage and MUST still steer `unblockCard` when absent; it MUST NOT gate Ready create/move/Start or general non-Triage placement.

### Guest vs agent entry

- Guest Move→Triage: column change only (no required reason, no `card.triage_requested`).
- Agents SHOULD use `kanban_request_triage` when a documented reason is required. `kanban_move` into `triage` may still apply when placement allows but MUST NOT set `blockReason` by itself.
- No guest “Request triage” button.
- `kanban_move` with source `triage` MUST refuse every target via domain placement (empty exits).

### `requestTriage`

- Input `{ id, reason, nowIso }` (wire omits `nowIso`; service injects).
- Validation: missing card → `Card not found: <id>`; blank trimmed reason → named error matching living blank block-reason pattern; board unchanged on throw.
- Success: column `triage`; set `blockReason` = reason; omit `blockType` and `blockedFromReview`; clear `triageSpecified` even when previously true; preserve existing `blockRetryCount` (and other block memory) when already set; preserve assignee / skills / model pins; from `done`/`archived` move to `triage` only without reopening children or undoing completion cascades; keep prior history fields except those explicitly cleared.
- Leaving `running`: close open attempt via living leave-running path with `outcome: 'blocked'` and summary derived from the reason (parity with typed block landing), plus applicable `card.run_ended`.
- Already in `triage`: same-column update of reason / cleared marker; no “already in column” throw; refresh timeline via new event.
- Events: append `card.triage_requested` `{ cardId, reason, timestamp }` and primary `card.moved` per living move ordering when the column changes (same-column: event without spurious move if living pattern for same-column updates differs — prefer emit `card.triage_requested` always; emit `card.moved` only when column actually changes).
- Timeline: `Triage requested: <reason>` in `section.card-events`.
- Same-reason `blockCard` → triage MUST keep living `card.blocked` and MUST NOT emit `card.triage_requested`.

### Catalog / specs touch list

- Add `requestTriage` to `BoardCommand` / apply allowlist (next primitive count in board-persistence).
- Register 15th plugin tool; update agent-board-tools count + schema.
- Delta specs: column-placement, card-move, session-start, card-dependencies (promotion), block-unblock (cross-ref only if needed), triage-orchestration or card-events timeline, agent-board-tools, board-persistence.

## Open Questions

None remaining — promotion choice **B** (unspecified children may promote when Ready is allowed), `requiresTriage` row removed for non-Triage sources, guest Move→Triage without reason vs agent `kanban_request_triage` with reason, and leave-running `outcome: 'blocked'` are locked above.
