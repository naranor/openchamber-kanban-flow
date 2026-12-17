# Apply: kanban-21-idempotent-create

**Branch:** `kanban-21-idempotent-create` (no worktree)

## Baseline

- `bun test` — exit 0 on branch before implementation (living suite green)

## Red → green log

1. Domain tests (`tests/idempotentCreateDomain.test.ts`) — red until `CreateCardInput.idempotencyKey`, `BoardState.idempotencyKeys`, `applyBoardCommand` hit, and `deleteCard` reclaim landed → green.
2. Store tests (`tests/idempotentCreateStore.test.ts`) — red until parse/serialize whitelist → green.
3. Service tests (`tests/idempotentCreateService.test.ts`) — red until early replay + `cardId` → green.
4. Plugin/UI tests — schema/non-string + form omit → green.
5. `bun test` / `bun run format` / `bun run typecheck` / `bun run lint` / `bun run check` — green.

## Downstream notes

- Recommend optional user-approved idempotency key length cap — **not installed**.
- Slice 22+ unchanged.
