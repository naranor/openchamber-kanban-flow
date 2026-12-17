# kanban-14-block-unblock apply log

- Branch: `kanban-14-block-unblock` (no worktree)
- Baseline: `bun test` — **573 pass**, 0 fail

## Red → green

| Step | Area | Notes |
|------|------|-------|
| 0.1 | Baseline | 573/573 green |
| 1 | Domain | `tests/blockUnblockDomain.test.ts`, `cardMove.test.ts` CONFIRMED columns; `blockCard`/`unblockCard`/`planBlockCard`, events, `completeCard` clear |
| 2 | Store + UI labels | `boardRepository` block fields + events; `cardEvents.ts` labels; `boardPersistenceSource`/`sessionStartStyles` purity carve-out for event kinds |
| 3 | Service | APPLY_TYPES 18, wire validation, show block fields; `service/main.js` rebuilt |
| 4 | Plugin | `kanban_block`/`kanban_unblock`; move gates; `plugin/index.js` rebuilt |
| 5 | Guest UI | `surfaceRenderer` block prompt/Unblock; `boardReady` handlers; CSS; `panel/*.js` rebuilt |
| 6–7 | Gate | Final **584** pass; `bun run check` exit 0 |

## Downstream

- Slice 15 multi-board: out of scope.
- Slice 18 dispatcher park should call the same block semantics.