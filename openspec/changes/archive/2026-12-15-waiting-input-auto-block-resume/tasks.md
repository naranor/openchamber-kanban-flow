## 1. Domain: marker, events, commands

- [x] 1.1 Add `awaitingInput?: 'question' | 'permission'` to `TaskCard` with parse rejection outside `blocked` and serialize omission (`src/domain/board.ts`, `src/store/boardRepository.ts`)
- [x] 1.2 Clear `awaitingInput` wherever block fields are cleared on leaving `blocked` (extend `withoutBlockType` paths, `completeCard`, raw move to `triage`)
- [x] 1.3 Add events `card.awaiting_input` and `card.session_resumed` to `src/domain/events.ts` with serialization and timeline labels
- [x] 1.4 Implement `blockAwaitingInput` with the validation order, attempt close summary, and no same-reason rule
- [x] 1.5 Implement `resumeBlockedSession` (blocked to running, new attempt on existing session id, no limit check, raw `moveCard` out of blocked to running still refused)
- [x] 1.6 Register both commands in `applyBoardCommand` and `src/domain/index.ts`; keep them out of `APPLY_TYPES`
- [x] 1.7 Add board setting `waitingInputPollSeconds` (optional positive integer, patch accepts `null`) with serialization round-trip

## 2. Service: events and lookup

- [x] 2.1 Extend `HANDLED_EVENT_TYPES` with `question-asked` and `permission-asked`; plan them to `blockAwaitingInput`
- [x] 2.2 Widen card lookup: running cards for ask events; running or awaiting-blocked cards for terminal events; keep ambiguity and goal rules
- [x] 2.3 Plan resume then review/block as one write for terminal events on awaiting-blocked cards
- [x] 2.4 Wake the dispatcher after `blockAwaitingInput` and `resumeBlockedSession` writes (`wakeModeAfterApply`)
- [x] 2.5 Add a separate status port `createHostSessionStatus` over host `sessions.status` (`src/service/hostSessions.ts`)
- [x] 2.6 Add `src/service/waitingInputPoller.ts`: per-board timers from `waitingInputPollSeconds`, status read, resume inside `enqueue` with re-check, reconcile after writes and on start
- [x] 2.7 Wire the poller in `src/service/app.ts` / `src/service/main.ts` without timers in `app.ts` or `sessionEvents.ts`
- [x] 2.8 Update `package.json` `sessionEvents.events`; rebuild `service/main.js` and `panel/*.js` with `bun run build`; pass `bun run verify:manifest`

## 3. UI

- [x] 3.1 Subscribe sessions and project live activity for blocked cards with `awaitingInput` (`src/ui/boardReady.ts` `runningProjectIds`, `buildSessionProjections`) and render the activity fact on them (`src/ui/surfaceRenderer.ts`)
- [x] 3.2 Add timeline labels for the two new events
- [x] 3.3 Add `waitingInputPollSeconds` to board settings UI (`src/ui/boardDispatcherSettings.ts`) with set and clear

## 4. Tests

- [x] 4.1 Domain tests: marker parse/serialize, `blockAwaitingInput`, `resumeBlockedSession`, repeated waits, unblock clears marker, resume over the limit
- [x] 4.2 Service tests: ask events block, terminal event on awaiting-blocked card, ambiguity/goal/subagent, one write and one emit, dispatcher wake
- [x] 4.3 Poller tests with injected timers and fake status: busy resumes, waiting/idle no-op, unset setting no timer, status rejection, concurrent unblock no-op
- [x] 4.4 Manifest and source-scan tests updated (events list, timer-free scan of `app.ts`/`sessionEvents.ts`)
- [x] 4.5 UI tests: blocked card shows `Activity:`, timeline labels, settings field
- [x] 4.6 Update the existing run-history and block-unblock tests that assert attempt creation or exits from Blocked
- [x] 4.7 `bun run check` green
