# Apply log — kanban-15-multi-board

**Branch:** `kanban-15-multi-board` (no worktree)

## Baseline

- `bun test` exit 0 on branch `kanban-15-multi-board` before implementation.

## Red → green

- Domain catalog + `applyBoardCatalogCommand` tests green (`tests/multiBoardDomain.test.ts`).
- Service/plugin/guest paths migrated to catalog + required `boardSlug`.
- Fake host parses query strings; preference key excluded from SoT `setCalls`; rendererSpy `setBoards` stub.
- Living suites updated for scoped apply/document/plugin wires.
- Final: `bun test` 591/591; `bun run format`; `bun run check` green.

## Downstream notes

- Slice 16 must not re-own board/events reload on `kanban-flow.board-changed` (badges + session status only).
- Slice 20 keeps `board-document.json` at data-dir root; attachment bytes live beside it.
- No global active board in the catalog; selection stays per-client.
