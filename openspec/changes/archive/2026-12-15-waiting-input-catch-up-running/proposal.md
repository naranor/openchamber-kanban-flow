## Why

`question-asked` / `permission-asked` are one-shot, at-most-once host events. A Running card whose session already waits for the user when the service is (re)started, when the manifest events are not yet approved, or when an event is lost, stays in Running forever. The existing poller only looks at cards already parked in Blocked. The host `sessions.status` returns `waiting` for exactly this state, so the poller can catch such cards up.

## What Changes

- The waiting-input poller also checks Running cards (non-goal, with `assigneeSessionId`) on boards that set `waitingInputPollSeconds`. Host status `waiting` blocks the card through `blockAwaitingInput`; `busy` and `idle` change nothing.
- The kind of the wait is unknown from status alone, so the marker gets a third value `unknown` (`awaitingInput: 'question' | 'permission' | 'unknown'`). Summary text `Waiting for user input: unknown`; timeline label `Waiting for user input (unknown)`.
- The poller arms a timer for a board whenever it has Blocked-with-marker or Running cards with a session. No new setting, no default, no new limit.
- Blocking from the poller re-checks column, goal flag and session id inside the service `enqueue`, like the resume path.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `waiting-input-session-resume`: marker values, `blockAwaitingInput` kind, poller behavior for Running cards.

## Impact

- `src/domain/board.ts`, `src/domain/events.ts`, `src/store/boardRepository.ts`, `src/ui/cardEvents.ts`
- `src/service/app.ts`, `src/service/waitingInputPoller.ts`, `src/service/main.ts`
- Rebuilt `service/main.js`, `panel/*.js`
- Tests for domain, poller and service
