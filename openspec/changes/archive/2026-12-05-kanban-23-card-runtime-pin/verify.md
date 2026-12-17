# Verify: kanban-23-card-runtime-pin

**Verified at**: 2026-12-05  
**Branch**: `kanban-23-card-runtime-pin`  
**Check**: `bun run check` green

## Purpose (for archive sync)

### session-start

A person starts a ready card; unpinned starts keep guest worktree; pinned (skills and/or model) use `POST /v1/session/start` with WithPin prompt and optional mapped model; empty pin omits overrides.

### card-editing

A person edits title, description, priority, tenant, and optional runtime pin (skills / model / modelProvider) in detail; absent pin keys preserve prior values; clear model clears provider.

### card-creation

A person or agent creates a card with optional explicit pin; pin does not inherit from parents.

### board-dispatcher

Dispatcher freezes WithPin prompt and model at prepare and passes mapped model into service `sessions.start`.

### board-service

`POST /v1/session/start` reloads the card, builds WithPin prompt, maps model, starts outside the mutex; show JSON includes pin when present.

### Remaining modified capabilities

`board-persistence`, `agent-board-tools`, `board-columns`, `card-dependencies`, `card-move`, `card-assignee`, `block-unblock`, `bulk-card-actions`, `run-history`, `live-board`, `multi-board`, and `triage-orchestration` carry ADDED/MODIFIED deltas (store round-trip, plugin show/create, preserve pin on mutations, decompose children omit pin, journal accepts pin `changedFields`).

## Evidence

- `openspec validate kanban-23-card-runtime-pin` — valid (warnings only on requirement length)
- `bun run check` — exit 0
- Domain/store/service/plugin/panel: `tests/runtimePin*.test.ts`
- Layout inventory tests updated for pin detail rows

## Manual-only note

Post-create unknown-skill chat errors after a successful session create do not revert column (SDK gap: skills only via prompt header; failure before `sessionId` keeps card `ready`).

## Requirement coverage

| Area | Spec | Evidence |
|------|------|----------|
| Dual Start | session-start | boardReady + panel tests |
| Pin edit | card-editing | updateCard + detail fields |
| Create pin | card-creation | create wire + plugin |
| Dispatcher freeze | board-dispatcher | prepareNextClaim + tick |
| Service route | board-service | `/v1/session/start` tests |
| Store | board-persistence | serialize key order + reject |
