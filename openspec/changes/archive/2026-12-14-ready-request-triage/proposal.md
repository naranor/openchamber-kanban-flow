## Why

Cards created in Ready (column-header or `kanban_create`) lack `triageSpecified`, so Start fails with `Card requires triage` even though the user placed them in Ready. That contradicts Hermes create-in-column goals. Triage must be recovery when work needs re-specification, not a preprocess gate. Fix the Ready/Start gate and add an explicit agent signal to send a card to Triage with a reason.

## What Changes

**Ready / Start / placement without triage marker**
- From: missing `triageSpecified` → placement Triage-only; Start throws `Card requires triage`
- To: for `columnId !== 'triage'`, unmarked cards share the specified-leaf free set; living rows stay: `activeError`→triage only, `requiresReview`→triage only, unfinished direct children→living child rows; Start ignores the marker; `requiresTriage` no longer means “targets=triage only” outside Triage
- Reason: create-in-Ready means ready to run
- Impact: breaking for code/tests that expected the refusal (unspecified→Ready, Start without marker)

**Move into vs out of Triage**
- From: unmarked cannot leave Triage; marked Triage cards can raw-move
- To: public move **into** Triage allowed when placement includes it; public **leave** from Triage refused for all cards (named placement refusal); Specify/Decompose only exit
- Impact: tighter Triage bay

**Promotion**
- From: unspecified children not promoted to Ready
- To: unmarked children MAY promote on parent-close / unlink / deleteCard when Ready is allowed
- Impact: rewrite “Unspecified child is not promoted”

**Marker semantics kept**
- `triageSpecified` still set by Specify/Decompose; still steers `unblockCard` (unmarked → triage); does not gate Ready create/move/Start

**`requestTriage` + tool**
- Domain/wire `requestTriage`; validate missing card / blank reason; land in triage; set `blockReason`; omit `blockType`/`blockedFromReview`; clear `triageSpecified`; preserve `blockRetryCount` when set; leave-running → `outcome: 'blocked'`; event `card.triage_requested`; timeline `Triage requested: <reason>`; `kanban_request_triage`
- Guest Move→Triage: column only, no reason event, no `blockReason` from move
- Agents SHOULD use the tool when a reason is required; `kanban_move` into triage MUST NOT set `blockReason`
- Same-reason `blockCard`→triage: living `card.blocked` only; MUST NOT emit `card.triage_requested`
- `unblockCard` for unmarked stays triage (unchanged)
- `requestTriage` / guest move into triage MUST NOT trigger auto-decompose

### Non-goals

- Heuristic auto-route to Triage on MODEL_FAILED / Start failure
- Guest “Request triage” button
- Specify/Decompose prompt text changes
- Changing living dispatcher typed `blockCard` park behavior beyond not inventing a new Start→Triage heuristic

## Capabilities

### New Capabilities

- `request-triage`: Domain/wire `requestTriage` contract (validation, fields, leave-running, events), guest vs agent entry rules, and boundaries vs `blockCard` / Move

### Modified Capabilities

- `column-placement`: Drop missing-marker Triage-only row; empty exits while in Triage (marked and unmarked); rewrite unspecified→Ready / `requiresTriage` docs
- `card-move`: Public leave from Triage refused; into Triage still allowed when placement says so
- `session-start`: Start without `triageSpecified` when other gates pass
- `card-dependencies`: Unmarked promote to Ready when allowed (parent-close/unlink/deleteCard)
- `agent-board-tools`: 15th tool `kanban_request_triage`; `kanban_move` from Triage refuses all targets
- `board-persistence`: `requestTriage` on `BoardCommand` (+1 primitive); `card.triage_requested` in event model / serialize / `eventsForCard` / timeline label
- `board-service`: Add `requestTriage` to `APPLY_TYPES` (+1)
- `run-history`: Leave-running on `requestTriage` closes open attempt as `blocked` with reason-based summary
- `block-unblock`: Cross-ref — same-reason block and unmarked unblock destinations unchanged; no `card.triage_requested` on block path
- `triage-orchestration`: Timeline for `card.triage_requested`; no auto-decompose on `requestTriage` or Move into Triage; prompts unchanged

## Impact

- Domain `board.ts` / `events.ts`, service apply, plugin tool + rebuild, Start/Move UI via placement
- Tests: Ready create+Start unmarked; move Ready unmarked; Triage leave refused (marked/unmarked); `requestTriage` edges; promotion; tool catalog; timeline
- Aligns living board with Hermes create-in-column; no new product goal beyond this fix
