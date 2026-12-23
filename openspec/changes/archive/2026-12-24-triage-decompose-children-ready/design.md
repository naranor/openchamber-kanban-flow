## Context

`expandDecomposeTriageCard` creates each child in `todo`, links parents, sets `triageDecomposedChildIds` on the triage card only, then `moveCard` to `ready` unless the child is `blockedBySibling` or `parentOfSibling`. `blockedBySibling` is a link whose `parentChildIndex` points at another new child. `moveCard` to `ready` throws when the card has unfinished direct children. `joinDecomposedParents` promotes a `todo` parent to `ready` only when that parent has `triageDecomposedChildIds` and every direct child is `done` or `archived`.

The locked gate: a parent enters Ready only when every direct child is Done or Archived. A child does not wait for its parent.

## Goals / Non-Goals

**Goals:**

- After a successful decompose, every new child with no direct child in that graph is in `ready`.
- Every new child that parents another new child stays in `todo` and is marked so join can move it to `ready` when those children close.
- Flat decompose behavior stays: children linked only to the triage card are already in `ready`.

**Non-Goals:**

- Moving a parent with open children to `ready`.
- Changing claim, start, review, or done so that parent column blocks a child.
- Changing `createCardGraph` column choice.
- New limits, retries, or model parameters.

## Decisions

1. **Leaf test is “no direct child in this graph”, not “no sibling parent link”.** A nested leaf has a parent among the new cards and still has an empty child set, so `columnPlacementTargets` includes `ready`. Drop the `blockedBySibling` skip. Keep the skip for a card that is `parentOfSibling`.

2. **Mark mid-level parents in the same chain.** After the root `setTriageDecomposedMarker`, emit `setTriageDecomposedMarker` for each new child that has at least one direct child in `createdChildIds`, with those direct ids only. `setTriageDecomposedMarker` does not require the card to be in `triage`. Join and the assembler prompt already key off this field.

3. **Command order stays create → update/assignee → links → markers → leaf moves → `recordTriageSpecified` → `leaveTriageToTodo` → `recordTriageDecomposed`.** Links exist before the ready moves, so placement sees unfinished children and refuses a parent move. Markers exist before any later close can join.

4. **Do not create children directly in `ready`.** Create in `todo`, then explicit `moveCard`, so placement still runs. A parent move must fail closed rather than bypass the gate.

## Risks / Trade-offs

- [Mid-level card later sent back to triage cannot be decomposed again while the marker is set] → Same idempotent notice as the root (`triage_children_already_created`). The marker is the join key; do not omit it to keep a second decompose.
- [Dispatcher claims nested leaves as soon as decompose commits] → Intended. “Do not start child work” still applies only to the triage agent turn, not to later claim of `ready` cards.
- [Spec `triage-orchestration` still says both children stay in `todo`] → Delta that scenario. Flat children are `ready`; only a parent-of-children stays `todo`.

## Migration Plan

No stored migration. Existing boards keep their columns. The next decompose uses the new expand. Rollback is reverting `expandDecomposeTriageCard` and the two spec deltas.

## Open Questions

None.
