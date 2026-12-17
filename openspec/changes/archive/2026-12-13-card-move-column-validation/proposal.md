## Why

A public move between columns does not check whether the card may sit in the target. Ready accepts a parent whose direct children are still open, a blocked card can leave for any column, and a card that still needs triage or review is not kept in To Do. One placement gate on public moveCard accepts the attempt or refuses it and names the column the card must occupy.

## What Changes

**Column placement gate**
- From: `moveCard` checks column id, card existence, same column, open parents on Done/Review, goal, and PR. Children do not block Ready. A blocked card may raw-move anywhere.
- To: After the same-column check, public `moveCard` runs `columnPlacementTargets`. Active error leaves only to Triage. Missing `triageSpecified` leaves only to Triage. Review leaves only to Triage. Unfinished direct children keep a specified card in To Do and allow only Triage from there, or only To Do from any other column. Ready is refused while a direct child is outside `done` and `archived`.
- Reason: Move attempts need a single yes/no plus the column the card belongs in.
- Impact: Breaking for raw moves that ignore those obligations. `moveCardInternal` stays exempt.

**Triage marker**
- From: `recordTriageSpecified` appends an event and does not change the card. Specify and decompose move to To Do before that event.
- To: The command sets `triageSpecified: true`. Both chains set the marker before `moveCard` to To Do.
- Reason: "Needs triage" must be a card fact, not a journal scan inside `moveCard`.
- Impact: Persistence and triage chains. No backfill of old cards.

**Unblock and parent cascade**
- From: Unblock lands on Review, Ready, or To Do from parents only. Closing a parent promotes a To Do child to Ready.
- To: Unblock sends an unspecified card to Triage, and sends Ready to To Do when that card's own children are unfinished. Cascade promotes to Ready only when the child passes the Ready rule.
- Reason: System landings must not put a card in a column the gate forbids.
- Impact: `unblockCard` and close-cascade callers.

## Capabilities

### New Capabilities

- `column-placement`: Predicates, allowed targets, exact refusal messages, UI/drag list, and the Ready child rule.

### Modified Capabilities

- `card-move`: Public `moveCard` calls the gate before the open-parent check. The ungated open-column scenario changes.
- `block-unblock`: Raw leave of an active block is only Triage. Unblock destination is narrowed. Product UI may move that card to Triage.
- `agent-board-tools`: `kanban_move` from Blocked to Triage applies `moveCard`. Other blocked-source targets still name `kanban_unblock`.
- `triage-orchestration`: Specify and decompose set `triageSpecified` before the move to To Do.
- `board-persistence`: Parse and serialize `triageSpecified?: true`. `recordTriageSpecified` updates the card.
- `card-dependencies`: Parent-close promotion to Ready requires the child placement rule.
- `board-columns`: Move-to options are `columnPlacementTargets`, plus Blocked when `blockCard` accepts the source.

## Impact

- `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`, `src/store` parse/serialize, `src/service/triageWire.ts`, `src/ui/surfaceRenderer.ts`, plugin `kanban_move`, domain and UI tests.
- No new manifest capabilities, no new limits, no create-column ban, no `completeCard` child gate.
