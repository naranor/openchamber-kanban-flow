# Verify — kanban-16-live-board

## Purpose

Deliver live session status on `running` cards (host `listSessions` once + `onSessions` push, no board mutation on session end) and panel-only unread rail badges for `card.moved` into `done`/`blocked`, backed by contiguous per-board `BoardEvent.seq`, without re-owning the existing `kanban-flow.board-changed` document reload path.

## Capabilities covered

- **live-board** (new): surface discriminant; live session projections; unread badge/cursors; post-reload hooks
- **board-persistence**: contiguous `seq` on every event; guest reject/upgrade rules; timeline ignores seq
- **board-service**: `openCatalog` seq upgrade-on-read; push wording (no session live-status polling); guest reload + session/badge hooks
- **board-columns**: running tiles show live session status; style allowlist for session APIs
- **session-start**: `subscribeHostSessions` helper; non-running stays static
- **board-filters**: foreign reload preserves `searchDraft` / filter generation
- **multi-board**: badge uses active boards + `boardSlug` document fetches
- **card-creation**: apply responses include contiguous `seq`

## Checks

- [x] `bun test` green
- [x] `bun run format` / `bun run typecheck` / `bun run lint` via `bun run check`
- [x] `panel/*.js` and `service/main.js` rebuilt
- [x] No new capabilities beyond `sessions` + `prompt`
- [x] Zero `saveBoard(` in `boardReady.ts`
- [x] `listSessions` / `onSessions` / `startSession` / `openSession` only in `src/host/sessions.ts`
