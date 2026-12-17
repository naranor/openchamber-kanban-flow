## Why

A Running card whose session waits for a user question or permission answer looks busy (`Activity: waiting-question`) but does no work. The board misleads the user and keeps counting the card as running. The board should show such a card as Blocked and bring it back to Running when the same session continues, without starting a second session.

## What Changes

**Waiting-input auto-block**
- From: a card stays Running while its session waits for the user.
- To: the service reacts to `question-asked` and `permission-asked` host events and blocks the matching Running card with `needs_input`, keeping `assigneeSessionId`.
- Reason: the board must reflect real work.
- Impact: non-breaking; manifest subscribes to two more event types (host re-approval needed).

**Resume on the same session**
- From: Blocked never returns to Running; `startCardSession` always opens a new session.
- To: new domain command `resumeBlockedSession` (Blocked -> Running, new run attempt on the existing session id, block fields cleared) for waiting-input blocks only.
- Reason: after the user answers inside the session it continues by itself; only the board record must catch up.
- Impact: non-breaking; Running may exceed `maxConcurrentRunning` until it drops, the dispatcher only stops starting new cards.

**Resume triggers**
- The service polls `sessions.status` for waiting-input-blocked cards; `busy` resumes the card. Poll interval is an optional board setting with no default (unset = no polling).
- `turn-finished` / `turn-failed` for a waiting-input-blocked card resume it first, then apply the existing review / block plan.

## Capabilities

### New Capabilities
- `waiting-input-session-resume`: auto-block on question/permission events, resume command, status polling and the poll setting.

### Modified Capabilities
- `session-turn-review`: manifest events, card lookup (ask events, terminal events for waiting-input-blocked cards) and the timer-free scope.
- `board-service`: manifest `sessionEvents.events` list.
- `board-columns`: manifest `sessionEvents.events` list.
- `block-unblock`: the resume transition is a second allowed exit from Blocked.
- `run-history`: a resumed run attempt is a second way to open an attempt, reusing the existing session id.

## Impact

- `src/domain/board.ts`, `src/domain/events.ts` (block marker, `resumeBlockedSession`, event kind).
- `src/service/sessionEvents.ts`, `src/service/app.ts`, new service poller (session status via `ServiceSessionControl`), `src/service/hostSessions.ts` (`status`).
- `package.json` manifest `sessionEvents.events`; rebuilt `service/main.js`.
- Board settings serialization (`src/store/boardRepository.ts`) and settings UI for the poll interval.
- Tests under `tests/`.
