## Design

### Problem

`createCard` / `kanban_create` may place a card in Ready without `triageSpecified`. Placement and `validateCardReadyToStart` then refuse with `Card requires triage`. Triage was wrongly used as a preprocess gate. Align with Hermes create-in-column: Ready means ready to run; Triage is recovery.

### Goals

1. Ready (create, move into, Start) works without `triageSpecified`.
2. Triage recovery entries: (a) same-reason typed `blockCard`, (b) `requestTriage`, (c) living unmarked `unblockCard` → triage (unchanged).
3. Leaving Triage: Specify / Decompose only (public leave refused for marked and unmarked).

### Non-goals

- Heuristic auto-route on MODEL_FAILED / Start failure.
- Guest “Request triage” button.
- Specify/Decompose prompt text changes.
- Changing unmarked `unblockCard` destination.
- Changing Specify/Decompose `NO_MODEL`/`MODEL_FAILED` leave-in-triage behavior.
- Triggering auto-decompose on `requestTriage` or Move into Triage.

### Capability map

Normative deltas land in: `request-triage` (new), `column-placement`, `card-move`, `session-start`, `card-dependencies`, `agent-board-tools`, `board-persistence`, `board-service`, `run-history`, `block-unblock` (cross-ref), `triage-orchestration`.

### Domain — placement & Start

- For `columnId !== 'triage'` without marker: same free set as specified leaf; keep `activeError` / `requiresReview` / unfinished-direct-children rows.
- Remove missing-marker → `['triage']` row. Rewrite `requiresTriage` docs/scenarios so they no longer mean “targets = triage only” for non-Triage sources (including “Unspecified card cannot enter Ready”).
- While `columnId === 'triage'`: public placement exits empty (even with marker). Refusal message for public leave: `Card requires triage` (reuse living name for leave-from-triage).
- Public move **into** `triage` allowed when source placement includes it; Move MUST NOT set `blockReason` and MUST NOT emit `card.triage_requested`.
- Unmarked children MAY promote to Ready on parent-close / unlink / deleteCard when Ready is allowed.
- `validateCardReadyToStart` MUST NOT check `triageSpecified`.
- Marker still set by Specify/Decompose; still steers unmarked `unblockCard` → triage.

### Domain — `requestTriage`

- Input `{ id, reason, nowIso }` (wire omits `nowIso`; **board-service** injects).
- Missing card → `Card not found: <id>`; blank trimmed reason → exact living blank block message `Block reason is required` (same string as `blockCard`); no mutation.
- Success: `columnId = 'triage'`; `blockReason = reason`; omit `blockType` / `blockedFromReview`; clear `triageSpecified`; preserve `blockRetryCount` when set; preserve `assigneeProjectId`, `assigneeSessionId`, `skills`, `model`, `modelProvider`; from done/archived no child reopen/cascade undo.
- Leave `running` (**run-history**): close open attempt with `outcome: 'blocked'` and summary equal to living typed `blockCard` leave-running summary for that reason; emit `card.run_ended` then `card.triage_requested` then `card.moved` when column changes.
- Already in triage: update reason / clear marker; always `card.triage_requested`; no `card.moved` if column unchanged; no “already in column” throw.
- Allowed from any column including done/archived.

### Events / persistence (**board-persistence**)

- Add `requestTriage` to `BoardCommand` (+1 primitive vs living union) and `applyBoardCommand` dispatch.
- `card.triage_requested` `{ kind, cardId, reason, timestamp, seq? }` in `BoardEvent` / `CardEvent`; serialize/parse; `eventsForCard` includes it.
- Timeline label in detail: `Triage requested: <reason>`.
- Same-reason `blockCard` → triage: living `card.blocked` only; MUST NOT emit `card.triage_requested` (**block-unblock**).

### Service (**board-service**)

- Add `requestTriage` to `APPLY_TYPES` (+1).
- Wire `{ type: 'requestTriage', input: { id, reason } }`; inject `nowIso` like `blockCard`.

### Plugin (**agent-board-tools**)

- Register `kanban_request_triage` `{ boardSlug, cardId, reason }` → apply `requestTriage` (15 tools).
- Tool is the conformance path for reason + `card.triage_requested`. Guidance: agents use it when documenting why triage is needed (not a soft SHOULD gate in tests).
- `kanban_move` from triage: refuse every target via domain placement.

### Guest UI

- No new button.
- Start on Ready without marker when other gates pass.
- Triage with empty placement: omit `div.card-detail-move` per living empty-list rule.
- Guest Move→Triage: column only.

### Orchestration (**triage-orchestration**)

- Timeline for `card.triage_requested`.
- Auto-decompose remains create-only into triage; `requestTriage` and Move into triage MUST NOT enqueue Decompose.
- Prompts unchanged.

### Testing

- Domain: Ready create+Start unmarked; move Ready unmarked; Triage leave refused marked/unmarked; into Triage without reason event; `requestTriage` edges; leave-running blocked; promotion unmarked child; block path no `triage_requested`.
- Persistence/service: serialize event; APPLY_TYPES includes type; apply injects nowIso.
- Plugin: tool + catalog count 15.
- Guest Start unmarked.
- No new OpenChamber manual e2e required (verify assumption).

### Risks

- Many living scenarios encode `Card requires triage` for unspecified→Ready; rewrite carefully.
- Stale “N primitives” / APPLY_TYPES counts in specs must update to living N+1, not invent old numbers.
