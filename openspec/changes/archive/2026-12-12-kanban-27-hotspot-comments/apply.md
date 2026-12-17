# Apply — kanban-27-hotspot-comments

- Branch: `kanban-27-hotspot-comments`
- Worktree: none (SFF)
- Baseline `bun test`: exit 0 on master before branch

## Red→green log

| Step | Command / file | Result |
|------|----------------|--------|
| 1.1 | `bun test tests/hotspotCommentsDomain.test.ts` (before impl) | red — module missing |
| 1.2 | `src/domain/hotspotComments.ts` | green |
| 2.1 | `bun test tests/hotspotCommentsService.test.ts` | red → green after `app.ts`/`hotspotWire.ts` |
| 3.1 | `bun test tests/hotspotCommentsGuest.test.ts` | green after UI + handlers |
| 5 | `bun run check` | green |

## Downstream

None (queue slice 27 complete).