## ADDED Requirements

### Requirement: Agent create records the caller as origin

`kanban_create` and `kanban_create_graph` MUST keep sending top-level `callerSessionId` from the execute context and MUST NOT add an origin argument. When apply carries a non-blank `callerSessionId`, the service MUST pass that string into the create command as `originSessionId`. The command JSON MUST NOT be able to name a different origin. A created card whose parents are not already in an origin tree MUST become a subscription root for that session, and every card created in that call MUST store the same `originSessionId`. A created card whose parents already share one `originSessionId` MUST keep that id and MUST NOT open a new subscription for the caller. Parents that carry two different origin session ids MUST make the command throw `Origin sessions differ` with no write. Apply with no `callerSessionId` MUST leave origin unset unless the new card hangs under an existing origin tree, in which case it inherits that tree.

#### Scenario: Orchestrator create subscribes the caller

- **WHEN** `kanban_create` runs with `sessionID` `origin-1` and no parents
- **THEN** the new card stores `originSessionId` `origin-1` and the board has one subscription `{ originSessionId: 'origin-1', rootCardId: <that card> }`

#### Scenario: Graph root and children share one subscription

- **WHEN** `kanban_create_graph` runs with `sessionID` `origin-1` and two nodes where the second parents the first
- **THEN** both cards store `originSessionId` `origin-1`, and only the parentless node is a subscription root

#### Scenario: Child create keeps the customer origin

- **WHEN** a worker session `worker-9` creates a card whose parent already has `originSessionId` `origin-1`
- **THEN** the child stores `originSessionId` `origin-1` and no subscription row is added for `worker-9`

#### Scenario: Mixed parent origins are refused

- **WHEN** create names two parents whose origin session ids differ
- **THEN** the error is `Origin sessions differ` and the board is unchanged
