# Verify: kanban-18-board-dispatcher

## Purpose

Board dispatcher claim+stale / stale-only passes with board-set concurrency, claim TTL from heartbeat/attempt/`updatedAtIso`, failure park via `blockCard`, guest settings/schedule UI, `sessionControl`, tick route, and plugin show lines for schedule/failure count — without invented numeric defaults or `service.schedule` cron.

## Capabilities covered

- **board-dispatcher** (ADDED): claim order, caps, session start/failure park, TTL stale release, wake/tick/coalesce/mutex split
- **board-service** (MODIFIED): `sessionControl`, APPLY_TYPES 27, tick, show schedule/failure, session adapter
- **board-persistence** (MODIFIED): dispatcher board/card fields + commands
- **session-start** (MODIFIED): shared gates; service start without worktree flag
- **run-history** (MODIFIED): abandoned on stale with open attempt
- **block-unblock** (MODIFIED): park destination
- **agent-board-tools** (MODIFIED): show schedule/failure lines
- **board-columns** / **board-filters** / **multi-board** / **live-board** / **card-assignee** / **card-editing** / **card-move** / **card-creation** (MODIFIED): wakes, UI strip, schedule busy

## Checks

- [x] Domain pick/TTL/failure/serialize tests green
- [x] Service claim/tick/wake/race/park tests green
- [x] UI dispatcher settings + card schedule mounted
- [x] Plugin show schedule/failure; twelve tools unchanged
- [x] `bun test` green
- [x] `bun run check` green (format, lint, typecheck, test, build, verify:manifest)
- [x] No invented defaults/cron; foreign dirty never staged

## Gaps / recommendations

- Idle TTL without tick/apply stalls until approved `service.schedule` or manual tick.
- Orphan sessions after race/apply-fail are logged; no `sessions.stop` in scope.
