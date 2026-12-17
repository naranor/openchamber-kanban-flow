# Apply log — kanban-17-triage-orchestration

- Branch: `kanban-17-triage-orchestration`
- Worktree: none (in-place on branch)
- Baseline: `bun test` exit 0 after planning commit `8a1dff9`

## Red → green

| Task | Red command / result | Green |
|------|----------------------|-------|
| 1.1 | `bun test tests/triageDomain.test.ts` — Export `applyBoardCommandChain` not found | 11 pass |
| 2.1 | Extended `tests/service.test.ts` triage cases (after 1.2 green) | 8 pass in file |
| 3.1 | `bun test tests/generateAdapter.test.ts` | 3 pass |
| 4–6 | Filter/triage panel expectation updates + full suite | `bun run check` exit 0; 619 tests across 68 files |

## Downstream notes

- 18 dispatcher; 19 delete/marker cleanup; 24 goal-loop reuses `generateText`; 25 swarm reuses `applyBoardCommandChain`.
