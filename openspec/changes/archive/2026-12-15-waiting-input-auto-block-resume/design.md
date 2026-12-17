## Context

A Running card whose session waits for the user (question form/page or permission) looks busy on the board. The host session continues by itself after the user answers; the board only mirrors it. The service already handles `turn-finished` / `turn-failed` (`handleSessionEvent` in `src/service/app.ts`, pure planning in `src/service/sessionEvents.ts`) and has host `sessions.status` (`idle | busy | waiting`) through `sessionControl`. The host sends `question-asked` / `permission-asked` but never a "user answered" event.

Constraints that shape the design:
- `blockCard` repeats of one reason route to Triage (`blockRetryCount`); repeated questions must not.
- Raw leave of Blocked is Triage only; `unblockCard` never targets Running; `startCardSession` always opens a new session.
- `session-turn-review` bans timers in `src/service/app.ts` and `src/service/sessionEvents.ts`.
- No unapproved limits, no implicit defaults.

## Goals / Non-Goals

**Goals:**
- Running card with a waiting session moves to Blocked automatically, without an open board.
- When the same session runs again the card returns to Running on the same `assigneeSessionId`, with a new run attempt, no new session.
- Resume works even if the turn ends while the card is still Blocked.

**Non-Goals:**
- No Ready fallback and no dispatcher involvement in resume.
- No new limit; no change to `maxConcurrentRunning` semantics.
- Not auto-resuming other blocks (turn failed, empty reply, manual, judge).
- Not answering questions or permissions from the board.

## Decisions

1. **Dedicated marker, not reason convention.** `TaskCard.awaitingInput?: 'question' | 'permission'`, present only while `columnId === 'blocked'` (parse rejects elsewhere, serialize omits). The waiting block does not write `blockReason` / `blockRetryCount`, so repeated waits never hit the same-reason Triage rule and existing block memory stays intact. Alternative: reason prefix with a `blockCard` bypass: rejected, string matching and invariant pairing (`blockReason` requires `blockRetryCount >= 1`).
2. **Two pure domain commands.** `blockAwaitingInput({ id, kind, nowIso })`: running card with `assigneeSessionId`; closes the open attempt as `blocked` with a fixed summary; moves to `blocked` with `blockType: 'needs_input'` and the marker. `resumeBlockedSession({ id, nowIso })`: blocked card with marker and `assigneeSessionId`; moves to `running`, drops `blockType` and marker, appends an open attempt with the existing session id. Both are service-internal and are not added to `APPLY_TYPES`. Events: `card.awaiting_input`, `card.session_resumed` plus the usual `card.run_ended` / `card.moved`. Any other exit from Blocked (unblock, move to Triage, complete) clears the marker through the existing block-field cleanup.
3. **Event-driven block.** Manifest events become `turn-finished`, `turn-failed`, `permission-asked`, `question-asked`. `planSessionEvent` maps the two new types to `blockAwaitingInput` for a matched running non-goal card.
4. **Resume has two triggers.**
   - Poller: new module `src/service/waitingInputPoller.ts` (the only place with a timer). Per board with `waitingInputPollSeconds` set, it periodically lists cards with the marker, reads `sessionControl.status(sessionId)`, and applies `resumeBlockedSession` when status is `busy`. `waiting` and `idle` change nothing. The setting is an optional positive integer on the board with no default; unset means no timer for that board. The timer set is reconciled after every catalog write and on start.
   - Safety net: `turn-finished` / `turn-failed` for a matched blocked card with the marker first plans `resumeBlockedSession`, then the existing review / block plan, in one write.
5. **Lookup widened, still session-keyed.** `findRunningCardsBySession` keeps its meaning; a new lookup returns running cards for ask events and running-or-awaiting-blocked cards for terminal events. Ambiguity rules (several matches, goal cards, `parentId !== null`) stay.
6. **Slots.** Resume ignores `maxConcurrentRunning`. The dispatcher counts Running cards, so it simply starts nothing new until the count is below the limit. Blocking frees a slot, so the wake after the write must also run for `blockAwaitingInput`, as it does for other leaves of Running.
7. **UI.** Live session activity is also shown for Blocked cards that carry the marker (subscription set and projection widen from `running` only to `running` plus marker). The card timeline gets labels for the two new events.

## Risks / Trade-offs

- [Host never signals "answered"] → poll plus terminal events; with the setting unset the card stays Blocked until the turn ends or the user unblocks. The user chose this trade-off.
- [User stops the turn: no event, status `idle`] → card stays Blocked; user unblocks manually (existing path). Documented, not auto-handled.
- [Dispatcher fills the freed slot, resume exceeds the limit] → accepted; the session already runs, no new starts until below the limit.
- [Event and poll race, or two polls] → every apply runs inside the service `enqueue` and re-checks the card's column and marker, so a second resume is a no-op.
- [Manifest event list grows] → host asks for re-approval of the package; `engines.openchamber` floor must still hold for `question-asked` / `permission-asked`; check with the SDK manifest parser (`bun run verify:manifest`).
- [New serialized field] → older stored boards parse unchanged (field optional); documents written by this version fail on a version that rejects unknown fields; no migration needed forward.

## Open Questions

- Exact `engines.openchamber` floor for the two new event types (verify with `verify:manifest` while implementing; do not change the floor without a failing check).
