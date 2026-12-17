## Why

Bulk and single `deleteCard` leave host sessions running: the service never calls `sessions.stop`, and sequential bulk delete can wake the dispatcher between cards so a parent is claimed while siblings are still being deleted. The started session then becomes an orphan (race-skip after `sessions.start`, or a live session with no card).

## What Changes

- After a successful delete persist, the service stops every host session that belonged to the removed card(s) via `sessions.stop` (best-effort; delete success does not depend on stop).
- On dispatcher race-skip after `sessions.start` (card gone / no longer claimable), the service also `sessions.stop`s that orphan `sessionId` (best-effort). Domain code stays free of host calls.
- New apply type `deleteCards` with `input.ids`: one enqueue, one journal replace, one emit, one wake evaluation. Deletes the whole set in descendants-before-ancestors order among the selected ids.
- Bulk delete UI uses one `deleteCards` apply instead of N×`deleteCard`. Single-card delete keeps `deleteCard` and also stops the session.
- **BREAKING** for callers that assumed race-skip and delete never stop sessions; host sessions are stopped intentionally.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board-service`: `deleteCards` in `APPLY_TYPES`; service stops sessions after `deleteCard` / `deleteCards`; wire and persist rules for the batch command.
- `board-persistence`: domain `deleteCards` batch (descendants-before-ancestors, atomic).
- `board-dispatcher`: race-skip after start must stop the orphan session; wake matrix includes `deleteCards` with the same ready/running predicate as `deleteCard`.
- `bulk-card-actions`: bulk delete confirms once then one `deleteCards` apply.
- `run-history`: clarify that domain `deleteCard` still must not call `sessions.stop`; stopping is a service duty.
- `agent-board-tools`: `APPLY_TYPES` length includes `deleteCards`; still no dedicated agent bulk-delete tool.

## Impact

- `src/service/app.ts`, `src/service/hostSessions.ts`, `src/service/dispatcher.ts`, `src/service/main.ts`
- `src/domain/deleteCard.ts` (batch helper) + `events.ts` / exports
- `src/ui/bulkCardRunner.ts`, `src/ui/boardReady.ts`
- Tests for service stop, race-skip stop, bulk wire, domain batch order
- Rebuilt `service/main.js`, `panel/*.js`
