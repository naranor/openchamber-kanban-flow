## Design Summary

Remove every runtime gate that reads `triageSpecified`. Keep storing and writing the marker. Unblock and resolve always land in Triage.

A card stays in Ready only when every direct child is Done or Archived and the card has no `resourceWait`. Otherwise it belongs in To Do. After specify, decompose, or repair, each finished card goes to Ready only when those criteria hold. A To Do card that later meets the criteria returns to Ready. A Ready card that later fails a criterion returns to To Do.

Project, free dispatcher slots, and a future `scheduledAtIso` are start checks. They do not move a card from Ready to To Do. The dispatcher still refuses to start a Ready card that fails those checks.

## Alternatives Considered

### Alternative A: Always land triage exits in Ready and let the dispatcher skip ineligible cards
- **Approach**: Specify, decompose, and repair put every involved card in Ready. Cards that fail Ready criteria stay there.
- **Pros**: One exit column.
- **Cons**: Ready would hold cards that the confirmed rule places in To Do.
- **Why not chosen**: Cards that fail Ready criteria must be in To Do.

### Alternative B: Delete the marker field
- **Approach**: Stop writing, clearing, and persisting `triageSpecified`.
- **Pros**: No leftover flag.
- **Cons**: Persistence and specify writes change without a behavior need once gates ignore the field.
- **Why not chosen**: The order removes requirements, not the stored field.

### Alternative C: Ignore the marker and place Ready versus To Do by the Ready criteria
- **Approach**: Unblock always Triage. Triage exit ignores the marker. Placement uses only unfinished direct children and `resourceWait`.
- **Pros**: Matches the confirmed column rule without a second dispatcher policy.
- **Cons**: Existing joins that promote only decomposed parents must also promote any To Do card that meets the criteria.
- **Why not chosen**: Chosen.

## Agreed Approach

Alternative C.

## Key Decisions

- Unblock and `resolveBlockedCard` always land in `triage`.
- Ready criteria: every direct child is Done or Archived, and `resourceWait` is absent. Grandchildren, parent status, project, and `triageSpecified` are not Ready criteria.
- A card that fails a Ready criterion MUST be in `todo`. A `todo` card that meets both criteria MUST move to `ready`.
- After specify, decompose, or repair, each involved card lands in `ready` or `todo` by those criteria.
- Missing project, full dispatcher slots, and a future schedule do not move a Ready card to To Do.
- `recordTriageSpecified`, triage clears, and persistence stay.
- Do not edit the active change `triage-decompose-children-ready`.

## Open Questions

None.
