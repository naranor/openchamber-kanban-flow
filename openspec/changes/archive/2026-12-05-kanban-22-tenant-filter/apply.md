# Apply: kanban-22-tenant-filter

**Iteration**: 1  
**Applied at**: 2026-12-05  
**Executor**: agent  
**Worktree**: none (branch `kanban-22-tenant-filter`, no git worktree)  
**Branch**: `kanban-22-tenant-filter`  
**Commits Range**: none (implementation commit follows)

## Tasks

Domain tenant + BoardFilters + create inheritance + update + store + service show/wire + plugin + filter UI + detail tenant field. Living inventory tests updated for fourth filter control and `card-detail-tenant`.

## Red → green log

| Step | Command | Result |
|------|---------|--------|
| Baseline | `bun test` | 678 pass |
| Domain tests | `bun test tests/tenantDomain.test.ts` | 21 pass (after implement) |
| Full suite mid | `bun test` | 7 fail (filter/detail inventory) → fixed living expectations |
| Full suite | `bun test` | green |
| Format | `bun run format` | fixed 4 files |
| Typecheck | `bun run typecheck` | green |
| Lint | `bun run lint` | green |
| Build | `bun run build` | panel/service/plugin rebuilt |
| Check | `bun run check` | green |

## Deviations

None from queue §22. Triage decompose still omits tenant/parentIds (explicit non-change). Reserved UI sentinel `__no_tenant__` maps to domain `filters.tenant === ''`.

## Downstream

- Recommend optional user-approved tenant length cap — not installed.
- Slice 23+ MUST preserve `TaskCard.tenant` and `BoardFilters.tenant`.

## Next step

Phase D: merge to master, archive, chore commit.
