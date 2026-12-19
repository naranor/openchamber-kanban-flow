## Design Summary

After `decomposeTriageCard`, every new child that has no direct child inside that same decompose graph is moved to `ready`. A new child that is the parent of another new child stays in `todo` and receives `triageDecomposedChildIds` listing those direct new children, so the existing join can move it to `ready` only after those children are `done` or `archived`.

An open parent does not keep a child in `todo`. The locked Ready gate still blocks a parent that has unfinished direct children.

## Alternatives Considered

### Alternative A: Move every new child to ready

- **Approach**: After links, `moveCard` to `ready` for every created child, including mid-level parents.
- **Pros**: One rule, matches a literal reading of “all children go to Ready”.
- **Cons**: `moveCard` to `ready` throws `Cannot move card to Ready while direct children are not Done` when the card still has open children, so the composite chain fails. Violates the locked parent Ready gate.
- **Why not chosen**: The chain must succeed, and a parent with open children must not enter Ready.

### Alternative B: Keep sibling-linked children in todo

- **Approach**: Leave today’s `blockedBySibling` skip: a child linked under another new child stays in `todo` until that parent child is closed.
- **Pros**: Already implemented and specified in `card-dependencies`.
- **Cons**: The child waits on an open parent. That contradicts the locked rule that child start ignores parent status. Hierarchical decompose (the prompt requires a hierarchy) parks the actual work in `todo`, so the dispatcher never claims it.
- **Why not chosen**: This is the bug.

### Alternative C: Ready for graph leaves only

- **Approach**: Create each child in `todo`, link, mark the triage root, mark each new parent with its direct new child ids, then `moveCard` to `ready` only for children that have no direct child in the new set.
- **Pros**: Leaves are claimable immediately. Mid-level parents stay in `todo` until their children close, then `joinDecomposedParents` promotes them because they carry the marker. Matches both locked rules.
- **Cons**: A mid-level card that later returns to `triage` is a decompose no-op, because the marker is already set.
- **Why not chosen**: This is the chosen approach.

## Agreed Approach

Alternative C. Change only the decompose expand in `expandDecomposeTriageCard` and the specs that still say a sibling-linked child stays in `todo` or that every created child remains in `todo`. Do not weaken the unfinished-children Ready gate. Do not make child start depend on parent column.

## Key Decisions

- “Child lands in Ready” means a new card with no unfinished direct children in the decompose graph, including a card whose parent is another new child.
- A new card that parents another new child stays in `todo`.
- That mid-level card gets `triageDecomposedChildIds` of its direct new children so join and the assembler prompt already apply when the last child closes.
- The triage root marker still lists every created child id. Idempotent re-decompose of the triage card is unchanged.
- Flat decompose (every child linked only to the triage card) already moves those children to `ready`. Keep that.
- Guest and agent decompose share `expandDecomposeTriageCard`. One expand covers both.

## Open Questions

None. The parent Ready gate is locked and is not reopened.
