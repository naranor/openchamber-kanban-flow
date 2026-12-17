# Apply: kanban-23-card-runtime-pin

- **Change**: kanban-23-card-runtime-pin
- **Iteration**: 1
- **Applied at**: 2026-12-05
- **Executor**: agent
- **Workspace**: branch `kanban-23-card-runtime-pin` (no worktree)
- **Commits**: planning `0f31742`; feat pending
- **Tasks**: complete through 7.x
- **Next step**: Phase D merge/archive

## Red → green log

| Step | Command | Result |
|------|---------|--------|
| 0.1 baseline | `bun test` | green (pre-impl) |
| 1.1 domain red | `bun test tests/runtimePinDomain.test.ts` | red then green after domain impl |
| 2.1 store | `bun test tests/runtimePinStore.test.ts` | green with store parse/serialize |
| 3.1 service | `bun test tests/runtimePinService.test.ts` | green with hostSessions/dispatcher/route |
| 4.1 plugin | `bun test tests/runtimePinPlugin.test.ts` | green |
| 5.1 panel | `bun test tests/runtimePinPanel.test.ts` | green (dual Start path) |
| 6.2 suite | `bun test` | 733 pass after layout/CARD_UPDATED_FIELDS updates |
| 6.2 format | `bun run format` | fixed 7 files |
| 6.2 typecheck | `bun run typecheck` | exit 0 |
| 6.2 lint | `bun run lint` | exit 0 after optional-chain fix |
| 7.1 check | `bun run check` | exit 0 |

## Downstream notes

- Slice 24+ must preserve `skills` / `model` / `modelProvider` on all card mutations and serializers.
- Recommend optional user-approved pin length/count cap — **not installed**.
- When SDK gains first-class skills on `sessions.start`, replace prompt-header skills with that API.
