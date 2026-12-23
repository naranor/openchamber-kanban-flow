## Why

`triageSpecified` still gates unblock, leaving Triage, and Ready after a resource wait. A blocked card must always return to Triage. A card that fails Ready criteria must sit in To Do, and a To Do card that meets those criteria must enter Ready.

## What Changes

**Unblock and resolve destination**
- From: missing `triageSpecified` sends unblock to Triage; a specified card can return to Review, Ready, or To Do.
- To: every successful unblock and resolve lands in Triage.
- Reason: a card that entered Blocked always needs triage.
- Impact: breaking for flows that expected unblock or resolve to resume Ready or Review.

**Leave Triage**
- From: leave requires `triageSpecified` and lands in To Do. Decompose then promotes only leaves.
- To: after specify, decompose, or repair, each involved card lands in Ready when Ready criteria hold, otherwise in To Do. Missing `triageSpecified` does not block the exit. Public move still cannot leave Triage.
- Reason: column placement follows Ready criteria.
- Impact: a parent with open children stays in To Do. A specified leaf goes to Ready.

**Ready and To Do invariant**
- From: a Ready card that fails a Ready criterion can stay in Ready, and a To Do card is promoted only on the decomposed-parent join or a marked resource-wait release.
- To: a Ready card that fails a criterion moves to To Do. A To Do card that meets the criteria moves to Ready. The marker is ignored.
- Reason: cards that do not satisfy Ready criteria belong in To Do.
- Impact: unmarked To Do leaves return to Ready when their direct children are closed and they have no `resourceWait`.

Project, dispatcher slots, and a future schedule stay start checks. They do not move a card from Ready to To Do.

The field stays persisted and written by specify and decompose. Clears on request triage and reject-to-triage stay.

## Capabilities

### New Capabilities

### Modified Capabilities
- `block-unblock`: unblock and resolve always land in Triage, without reading `triageSpecified`.
- `board-service`: Triage leave no longer requires the marker and then places the card by Ready criteria.
- `card-move`: an unmarked leaf may move to Ready; decompose places the parent by Ready criteria.
- `card-dependencies`: Ready and To Do placement ignores the marker and follows unfinished direct children.
- `column-placement`: Ready membership follows Ready criteria; a failing Ready card belongs in To Do.
- `triage-orchestration`: specify, decompose, and repair place finished cards by Ready criteria.
- `resource-locks`: wait release places the card by Ready criteria, ignoring the marker.

## Impact

Domain unblock, Triage leave, decompose and repair chains, Ready/To Do settlement, resource-wait settlement, and tests that expect the old triage or unblock columns. Storage of `triageSpecified` stays. Dispatcher start checks stay. No new settings, limits, or defaults.
