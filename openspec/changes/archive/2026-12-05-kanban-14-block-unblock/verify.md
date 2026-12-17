# kanban-14-block-unblock verification

## Purpose texts (for archive → main specs)

| Spec | Purpose |
|------|---------|
| block-unblock | Typed block/unblock with dedicated fields, same-reason triage, dependency routing, events, and acceptance matrix. |
| agent-board-tools | Ten plugin tools including kanban_block/kanban_unblock; move/show gates aligned with typed block. |
| board-service | APPLY_TYPES 18; strict blockCard/unblockCard wire; show JSON block fields. |
| board-persistence | BoardCommand 18; card.blocked/card.unblocked events and timeline labels; store key order. |
| card-move | Product intercept for blocked; CONFIRMED columns done+archived only; exit blocked via unblock. |
| run-history | Typed block sets run summary; dependency→todo abandoned; unblock does not touch attempts. |
| review-handoff | Block from review omits reviewSummary; unblock to review without restore; counter untouched on return. |
| card-editing | Block prompt, Unblock, holdsDrafts, Escape order, section.card-block, apply-only handlers. |
| board-columns | Blocked column heading count only; no reason in header. |
| card-dependencies | openParentsOf reused for block/unblock routing. |

## Verification checklist

- [x] `bun test` — 584 pass (baseline 573)
- [x] `bun run format` / `typecheck` / `lint` green
- [x] `bun run check` exit 0 (build panel/service/plugin)
- [x] `openspec validate kanban-14-block-unblock` exit 0
- [x] Domain/store/service/plugin/UI match design errors and event orders
- [x] Zero `saveBoard(` in boardReady; APPLY_TYPES length 18; plugin tools 10

## Deviations

- Purity tests: `cardEvents.ts` exempted from column-literal ban (event kinds/labels require `card.blocked` strings).

## Downstream

- Slice 15 multi-board: unchanged scope here.
- Slice 18 dispatcher park should reuse same block semantics.