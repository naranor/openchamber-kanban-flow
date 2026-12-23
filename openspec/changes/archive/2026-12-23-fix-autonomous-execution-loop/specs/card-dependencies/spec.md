## MODIFIED Requirements

### Requirement: Uniform parent-child gates

`parentIds` MUST be the sole source of card ordering. A producer MUST be a child of its consumer. Parent status MUST NOT influence child start, claim, review, completion, eligibility or idle diagnostics. `openParentsOf` MUST remain informational. A parent MUST NOT become or remain Ready while any direct child is outside Done or Archived. Manual and automated starts, placement, review rejection and unblock MUST enforce the same gate. A refused Ready move MUST report `Cannot move card to Ready while direct children are not Done: …` naming the unfinished children.

`expandDecomposeTriageCard` MUST create children in To Do, validate and apply links, mark the Triage parent with every created child ID and each new intermediate consumer with its direct child IDs. It MUST promote eligible leaves to Ready after all links are known. Independent siblings MUST NOT wait for each other.

#### Scenario: Child in ready starts while parent is in todo

- **WHEN** an assigned Ready leaf has a To Do parent
- **THEN** `validateCardReadyToStart` accepts the child without testing parent status

#### Scenario: Parent with open child cannot enter ready

- **WHEN** a parent has an unfinished direct producer
- **THEN** moving the parent to Ready fails and names that producer

#### Scenario: Decompose moves leaf children to ready

- **WHEN** a split contains independent direct children
- **THEN** the eligible leaves enter Ready and the parent waits in To Do

#### Scenario: Sibling link stays in todo

- **WHEN** A and B belong to P and B also has A in its `parentIds`
- **THEN** B can start, request review and finish while A and P are in To Do, and A cannot enter Ready while B is open

#### Scenario: A prerequisite reopens

- **WHEN** a direct child of a Ready card reopens
- **THEN** its parent loses Ready eligibility and cannot be claimed, without demoting other independent producers

### Requirement: Decomposed parent joins to ready when children close

Closing a child as Done or Archived MUST reevaluate each direct parent in To Do in the same command regardless of `triageDecomposedChildIds`. If every direct child is closed and no resource wait remains, the parent MUST move to Ready with a `card.moved` cascade from To Do, never directly to Done. A parent in another column, an unrelated backlog card, or a consumer still waiting MUST NOT be promoted. Completing a joined parent MUST preserve its own completion summary.

#### Scenario: One producer serves multiple parents

- **WHEN** a producer closes and is the last open child of a manually linked parent and a decomposed parent
- **THEN** both eligible parents receive their own cascade move, while an unrelated To Do card stays put

#### Scenario: Last child done moves the parent to ready

- **WHEN** the last open child of an otherwise eligible To Do parent enters Done
- **THEN** the same command emits its parent's cascade move to Ready

#### Scenario: An earlier child close leaves the parent in todo

- **WHEN** a consumer still has an open child or an outstanding resource wait
- **THEN** closing another child does not dispatch the consumer

#### Scenario: Completing the joined parent reaches done

- **WHEN** the joined parent completes successfully
- **THEN** it enters Done with its own completion summary

## ADDED Requirements

### Requirement: Repair dependency direction as one graph change

A Triage repair MUST validate removals and additions against the observed graph and evaluate the resulting graph before publishing any move. It MUST reject missing endpoints, self-links, duplicate edges, cycles, incompatible origins and changes that invalidate running work or active resource ownership. It MUST preserve unrelated edges and history. Only affected cards whose blockers changed may advance; an ordinary unlink or deletion alone MUST NOT activate unrelated backlog work.

#### Scenario: Reverse the edge

- **WHEN** producer P waits for report R by mistake and Triage removes P from R's parents and adds R to P's parents
- **THEN** R waits in To Do, P becomes eligible if otherwise clear, and no intermediate state permits R to run first

#### Scenario: Invalid final graph

- **WHEN** another path would create a cycle after a reversal
- **THEN** the whole repair fails and the original links, placements and event history remain intact
