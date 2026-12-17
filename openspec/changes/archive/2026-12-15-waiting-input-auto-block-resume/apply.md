# Apply Receipt

**Change**: `waiting-input-auto-block-resume`
**Iteration**: `1`
**Applied at**: `2026-12-15T12:00:00+03:00`
**Worktree**: N/A (implemented on feature branch in main checkout, no worktree)
**Branch**: `waiting-input-auto-block-resume`
**Executor**: agent (manual TDD on branch, no worktree)

## Progress

- **Tasks completed**: 25 of 25
- **Remaining**: none

## Commit range

- Scaffold: `9280de1` — docs(openspec): scaffold waiting-input-auto-block-resume change
- Implementation: not committed yet (commit only on user request)

## Notes

- Domain: marker `awaitingInput`, commands `blockAwaitingInput` / `resumeBlockedSession`, events `card.awaiting_input` / `card.session_resumed`, board setting `waitingInputPollSeconds`.
- Service: `question-asked` / `permission-asked` block the Running card; terminal events resume first, then review/block in one write; new `waitingInputPoller.ts` polls `sessions.status` per board setting (timers injected, real `setInterval` only in `main.ts`).
- UI: `hasLiveSession` shows `Activity:` on awaiting-blocked cards; settings field "Waiting-input poll interval (seconds)".
- Manifest `sessionEvents.events` now lists four events; `bun run verify:manifest` passes.
- `bun run check` green; `service/main.js`, `panel/*.js` rebuilt.
