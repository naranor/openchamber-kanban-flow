## Why

Hierarchical decompose parks the card that should run in `todo`. `expandDecomposeTriageCard` skips `moveCard` to `ready` when a child is linked under another new child (`blockedBySibling`). The dispatcher only claims `ready`, so that work never starts. Child start must ignore an open parent. A parent still must not enter Ready while a direct child is open.

## What Changes

**Decompose child column**
- From: a child linked to another new child stays in `todo`, and so does that parent child.
- To: a new child with no direct child in the same decompose graph moves to `ready`. A new child that parents another new child stays in `todo`.
- Reason: the leaf is the work; the parent waits for it.
- Impact: non-breaking for flat decompose (those children already land in `ready`). Nested decompose changes column of the dependent child from `todo` to `ready`.

**Mid-level join**
- From: only the triage root gets `triageDecomposedChildIds`, so a mid-level parent never joins to `ready` when its children close.
- To: each new parent in the graph gets `triageDecomposedChildIds` of its direct new children. Existing `joinDecomposedParents` then promotes it.
- Reason: the locked rule is that the parent becomes Ready when every direct child is Done or Archived.
- Impact: a later decompose of that mid-level card is a no-op while the marker is set.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `card-dependencies`: replace the sibling-link “stay in todo” rule. Leaves of the decompose graph, including nested ones, move to `ready`. Parents of new children stay in `todo` and carry the decompose marker.
- `triage-orchestration`: the decompose apply chain and the “children exist in todo” scenario must match that placement.

## Impact

- `src/service/triageWire.ts` (`expandDecomposeTriageCard`)
- `tests/triageDecomposeJoin.test.ts` (sibling-link expectation)
- Specs `openspec/specs/card-dependencies/spec.md` and `openspec/specs/triage-orchestration/spec.md` via deltas
- Guest and agent decompose both use this expand. No new wire field. No Ready-gate change.
