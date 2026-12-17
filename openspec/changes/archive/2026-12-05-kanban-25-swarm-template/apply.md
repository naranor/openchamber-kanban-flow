# Apply log — kanban-25-swarm-template

- Branch: `kanban-25-swarm-template`
- Worktree: none (SFF on branch)
- Baseline: `bun test` exit 0 on master before branch

## Red → green

| Task | Red command | Notes |
|------|-------------|-------|
| 1.1 | `bun test tests/swarmTemplateDomain.test.ts` (initially against missing command) | Implemented with domain + delete prune |
| 2.1 | store tests against missing event kind | Implemented boardRepository |
| 3.1 | service tests | expand + APPLY_TYPES + wake |
| 4.1 | guest UI tests | form mount + BOARD_COLUMNS |
| 5–6 | `bun test` / `format` / `typecheck` / `lint` / `check` | all green |

## Downstream

- Recommend optional user-approved max-N for swarm workers — not installed.
- Next slices: 26 PR contract, 27 hotspot comments; preserve goal/tenant/pin.
