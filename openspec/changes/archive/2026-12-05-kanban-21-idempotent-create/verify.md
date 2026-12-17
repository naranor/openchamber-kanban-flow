# Verify: kanban-21-idempotent-create

## Purpose

Optional per-board idempotency key on card create: first keyed call creates and returns `cardId`; later calls with the same key return the same current card without a second create, write, emit, or dispatcher wake. Guest UI omits the key; plugin `kanban_create` accepts it. Capabilities touched: `card-creation`, `board-persistence`, `board-service`, `agent-board-tools`, `multi-board`, `board-dispatcher`, `board-columns`, `live-board`.

## Checks

- [x] Domain keyed miss / hit / delete reclaim / case+trim
- [x] Store round-trip + invalid shape reject
- [x] Service replay early return + `cardId` + multi-board isolation
- [x] Plugin optional key forward/omit/reject
- [x] Guest form omits key
- [x] `bun test` / `bun run check` green
- [x] `openspec validate kanban-21-idempotent-create`
