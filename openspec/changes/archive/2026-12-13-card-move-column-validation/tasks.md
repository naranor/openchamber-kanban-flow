## 1. Domain placement

- [x] 1.1 Add `columnPlacementTargets` and the refusal check in public `moveCard` only, with tests for every row and message in `column-placement`
- [x] 1.2 Export the function from `src/domain/index.ts`

## 2. Triage marker

- [x] 2.1 Add `triageSpecified?: true` on `TaskCard`, parse and serialize it, reject non-`true`
- [x] 2.2 `recordTriageSpecified` sets the marker and `updatedAtIso` without changing `columnId`
- [x] 2.3 Reorder specify and decompose chains so `recordTriageSpecified` runs before `moveCard` to `todo`; children stay unmarked

## 3. System landings

- [x] 3.1 Narrow `unblockCard` destination per `block-unblock`
- [x] 3.2 Skip Ready promotion in parent-close, unlink, and `deleteCard` when the child fails the Ready rule
- [x] 3.3 `validateCardReadyToStart` refuses a card that placement would refuse for `ready`

## 4. Surfaces

- [x] 4.1 Move select and drag use `columnPlacementTargets`, plus Blocked when `blockCard` can accept the source
- [x] 4.2 From Blocked, Triage calls `onMoveCard`; Done still opens the complete prompt
- [x] 4.3 `kanban_move` from Blocked to Triage applies `moveCard`; other blocked-source targets still name `kanban_unblock`

## 5. Existing tests

- [x] 5.1 Update fixtures that raw-move without `triageSpecified` or that leave an active block for a column other than Triage
- [x] 5.2 Run `bun test` and `bun run typecheck` and fix failures caused by this gate
