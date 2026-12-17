# Verify: kanban-22-tenant-filter

**Verified at**: 2026-12-05  
**Branch**: `kanban-22-tenant-filter`  
**Check**: `bun run check` green

## Purpose (for archive sync)

### board-filters

A person narrows the visible board by text search, assignee project, show-archived, and tenant (including empty «Без тенанта»); filters are stored on the board document and never delete cards.

### card-creation

A person or agent creates a card; optional tenant and parentIds support create-time inheritance of the first non-empty parent tenant unless tenant is explicit.

### card-editing

A person edits title, description, priority, and optional tenant through the detail panel; absent tenant on update preserves the label.

### Remaining modified capabilities

`card-dependencies`, `board-persistence`, `board-service`, `agent-board-tools`, `multi-board`, `board-dispatcher`, `triage-orchestration`, `board-columns`, and `live-board` carry the ADDED delta requirements from this change (create-time parents without tenant recompute on link; store/show/plugin tenant fields; board-scoped filter; demotion wake rules; decompose non-inherit; column inventory unchanged; filter apply remains event-free).

## Evidence

- `openspec validate kanban-22-tenant-filter` — valid (warnings only on requirement length)
- `bun run check` — exit 0
- Domain: `tests/tenantDomain.test.ts` (21 pass)
- UI inventory tests updated for tenant select and detail tenant row

## Requirement coverage

| Area | Spec | Evidence |
|------|------|----------|
| Filter model + UI | board-filters | domain + boardFilters + surfaceRenderer |
| Create inherit | card-creation | createCard + applyBoardCommand columnId |
| Edit tenant | card-editing | updateCard + detail field |
| Store | board-persistence | parse/serialize tenant |
| Service/plugin | board-service / agent-board-tools | show JSON + create wire |
| Multi-board / dispatcher / triage / columns / live | deltas | non-change + demotion wake |
