# Apply — kanban-19-bulk-card-actions

## Execution Context

- **Branch:** `kanban-19-bulk-card-actions` (no git worktree)
- **Planning commit:** `0b77ac1` docs(kanban-19)
- **Worktree:** none

## Red → Green Log

| Task | Suite | Red | Green |
|------|-------|-----|-------|
| 0.1 baseline | `bun test` | — | 638 pass |
| 1.1 domain | `tests/deleteCardDomain.test.ts` | missing API / throws | green |
| 2.1 service | `tests/service.test.ts` | APPLY 27, no delete | green 28 + delete replace |
| 3.1 bulk UI | `tests/bulkCardActions*.test.ts` | no module | green |
| 4.1 plugin | `tests/plugin.test.ts` | — | green (12 tools unchanged) |
| 5.2 full | `bun run check` | — | green (653 tests) |

## Downstream

- Slice 20 attachments: delete must later clean attachment refs.
- Bulk same-summary refuse enforced in UI runner.
- Prune + `renumberEventSeqs` delivered for live-board cursors.

## Deviations

- Bulk prompts use `window.prompt`/`confirm` instead of living prompt sections; handlers remain living board commands (`onCompleteCard` / `onBlockCard` / `onMoveCard` / `onDeleteCard`).
