# Apply: kanban-18-board-dispatcher

- **Change**: kanban-18-board-dispatcher
- **Iteration**: 1
- **Applied at**: 2026-12-05
- **Executor**: agent
- **Workspace**: branch `kanban-18-board-dispatcher` (no worktree)
- **Commits**: planning `d9605e0`; feat pending
- **Tasks**: complete through 6.x
- **Next step**: Phase D merge/archive

## Red → green log

| Step | Command | Result |
|------|---------|--------|
| 0.1 baseline | `bun test` | green (before branch) |
| 1.1 domain red | `bun test tests/dispatcherDomain.test.ts` | red then green after domain fields/commands |
| 2.1 service | `bun test tests/serviceDispatcher.test.ts` | red (catalog/drain) then green after mutex-split pass + flush |
| 3–4 UI/plugin | panel filters + schedule + show lines | green after expectation updates |
| 5–6 | `bun run format` + `bun run check` | green |

## Downstream notes

- Slice 19 bulk / 20 attachments / 23 runtime pin on next start (dispatcher too).
- Park follows slice-14 `blockCard` (blocked or triage), not queue blocked-only.
- Recommend user-approved `service.schedule` cron for idle wakes (not installed).
