## 1. Decompose expand

- [ ] 1.1 In `expandDecomposeTriageCard` (`src/service/triageWire.ts`), after the triage-parent `setTriageDecomposedMarker`, append `setTriageDecomposedMarker` for each created child that is the parent of at least one other created child. The marker lists only that child’s direct created child ids.
- [ ] 1.2 Replace the `blockedBySibling` skip. Append `moveCard` to `ready` only for a created child that has no direct child in the created set. Keep a created parent of another created child in `todo`.

## 2. Tests

- [ ] 2.1 Rewrite `decompose leaves a sibling-linked child and its parent in todo` in `tests/triageDecomposeJoin.test.ts`: child `b` (linked under `a`) is `ready`; `a` stays `todo` with `triageDecomposedChildIds` equal to `['b']`; triage card `t` stays `todo` with `triageDecomposedChildIds` equal to `['a', 'b']`.
- [ ] 2.2 Add a domain test: after that decompose, `completeCard` on `b` moves `a` to `ready` with a cascade `card.moved` from `todo` to `ready`, and leaves `t` in `todo`.
- [ ] 2.3 Run `bun test tests/triageDecomposeJoin.test.ts` and fix only failures caused by this placement change.
