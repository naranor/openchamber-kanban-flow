# Verify — kanban-17-triage-orchestration

## Purpose

Deliver triage specify («Уточнить») and decompose («Разложить») on the open board via guest `host.generate` (capability `model`), atomic composite service apply with contiguous `seq`, off-by-default auto-decompose for newly created triage cards, idempotent re-decompose marker, and agent tools `kanban_clarify` / `kanban_decompose` without service-side LLM.

## Capabilities covered

- **triage-orchestration** (new): generate contracts; composite specify/decompose; auto-decompose; marker; projects resolution; triage UI
- **agent-board-tools**: twelve tools; clarify/decompose; show marker line
- **board-service**: APPLY_TYPES 25; composite expand; notice no-op; capabilities include `model` (guest-only)
- **board-persistence**: `applyBoardCommandChain`; 22 primitives; triage/autoDecompose fields and events
- **board-columns**: `section.card-triage`; capabilities `['sessions','prompt','model']`
- **board-filters**: «Авторазложение» switch
- **card-creation**: create-only auto-decompose trigger
- **card-dependencies** / **card-assignee** / **card-editing** / **card-move**: chain composition
- **multi-board**: `boardSlug` on triage applies
- **live-board**: triage busy holds detail across reload

## Checks

- [x] `bun test` green (619 tests)
- [x] `bun run format` / `typecheck` / `lint` / `build` / `verify:manifest` via `bun run check`
- [x] `panel/*.js`, `service/main.js`, `plugin/index.js` rebuilt
- [x] Capabilities `['sessions', 'prompt', 'model']`
- [x] Zero `saveBoard(` in `boardReady.ts`
- [x] `host.generate` only in `src/host/generate.ts`; service/plugin model-free
- [x] Work ran on branch `kanban-17-triage-orchestration` with no worktree
