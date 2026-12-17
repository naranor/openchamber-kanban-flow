## ADDED Requirements

### Requirement: Triage decompose composes parent and child links via linkCardParent in chain

`decomposeTriageCard` `kind: 'decompose'` MUST expand all `links` in array order to primitive `linkCardParent` after all child `createCard`/`setCardAssignee` steps, resolving `childIndex` and optional `parentChildIndex` to real ids assigned during expand. Every child MUST have at least one link with `parentCardId` equal to the original target `cardId`; any other `parentCardId` MUST reject the composite before mutation. Cycle detection MUST use existing `linkCardParent` domain rules; failure MUST abort the whole chain with no write. `setTriageDecomposedMarker` MUST run after all links succeed and record created child ids in children array order.

#### Scenario: Parent link required for each child

- **WHEN** decompose wire has two children but only one link pointing at the original parent for child index `0`
- **THEN** apply rejects before write and the board is unchanged

#### Scenario: Child-child link uses parentChildIndex

- **WHEN** decompose wire links child index `1` to parent child index `0` and both also link to the original parent card id
- **THEN** persisted graph includes both parent edges and the child-child edge with events `[card.linked, …]` in wire link order after creates