## Design Summary

Problem: a card in Running whose session waits for the user (question or permission) looks busy on the board (`Activity: waiting-question`) but is not working.

Observed facts (read-only inspection):
- The host session keeps running on its own. After the user answers inside the session, the session continues without any board action. The board only mirrors state.
- The service already receives host session events (`POST /session-events`, `src/service/app.ts` `handleSessionEvent`). The manifest subscribes only to `turn-finished` and `turn-failed`. The host also offers `question-asked`, `permission-asked`, `turn-started`.
- The host emits NO "user answered" event. The service has `sessions.status(sessionId)` returning `idle | busy | waiting`.
- `handleSessionEvent` only matches cards in `running`; a Blocked card whose session later finishes would be missed.
- `blockCard` from Running closes the open run attempt as `blocked` and keeps `assigneeSessionId` on the card.
- `unblockCard` never targets Running; `startCardSession` (Ready -> Running) always opens a NEW session. Neither fits "the same session is running again".
- `planBlockCard` sends the card to Triage when the same reason is blocked twice (`blockRetryCount`). Repeated questions in one session would hit this.
- The service has no timers today: the dispatcher is event-driven (`schedulePass`).

Design:
1. Subscribe the service to `question-asked` and `permission-asked`. For a Running, non-goal card pinned to the session, apply `blockCard` with `blockType: needs_input` and a reason that marks it as a waiting-input block. The block must not feed the "same reason twice -> Triage" rule.
2. New domain command `resumeBlockedSession`: Blocked -> Running for a card that holds `assigneeSessionId` and was blocked by waiting-input. It opens a new run attempt on the SAME session id and clears block fields. It never starts a session and never goes through the dispatcher.
3. Resume triggers (service side, work without an open board):
   - Poll `sessions.status` for waiting-input-blocked cards; `busy` triggers `resumeBlockedSession`. The poll interval is a board-level setting with no default: unset means the poll does not run.
   - Safety net: `turn-finished` / `turn-failed` for a waiting-input-blocked card first resumes it, then applies the existing review / block plan.
4. Ready is not used. The session is already running, so the card returns to Running even when the running count is at `maxConcurrentRunning`. The dispatcher only stops starting new cards until the count drops; no new limit is introduced.
5. The guest UI keeps showing live activity for Blocked cards that hold a session, so the question stays visible.

## Alternatives Considered

### Alternative A: UI-only indicator, no column change
- **Approach**: chip / counter / open-session button driven by session activity; card stays in Running.
- **Pros**: no domain change, no flapping, no slot semantics.
- **Cons**: card still sits in Running and counts toward limits while not working; board stays misleading in other views.
- **Why not chosen**: user wants the board state itself to be correct.

### Alternative B: Blocked then Ready, dispatcher resumes
- **Approach**: after the answer move the card to Ready when slots are full.
- **Pros**: respects the running limit.
- **Cons**: dispatcher only starts new sessions; it would duplicate a session that is already running.
- **Why not chosen**: wrong model; the session is already running.

### Alternative C: Blocked then Running via new resume command (chosen)
- **Approach**: see Design.
- **Pros**: the board matches the session; one session per card; no duplicate starts.
- **Cons**: needs a resume trigger (no host answer event), a new command and a poll setting.
- **Why not chosen**: n/a, this is the chosen option.

## Agreed Approach

Alternative C. Block on `question-asked` / `permission-asked`; resume on the same session through a new domain command; resume detection by `sessions.status` polling (interval is an explicit board setting, unset = off) plus `turn-finished` / `turn-failed` as a safety net. Running may temporarily exceed `maxConcurrentRunning`; the dispatcher just waits.

## Key Decisions

- The user chose "poll plus turn events" as the resume trigger.
- No Ready fallback; return is always Running.
- Poll interval is a typed board setting with no default value (no unapproved limits, no implicit defaults).
- Waiting-input blocks are recognizable (marker) so unrelated blocks (turn failed, empty reply, manual) are never auto-resumed.
- Repeated waiting blocks must not trigger the retry-to-Triage rule.

## Open Questions

- Does `turn-started` fire after an answer inside the same turn? Not relied upon; not subscribed.
- Marker shape for waiting-input blocks (dedicated field vs reason convention): decide in design.
- Where the poll setting lives in `BoardState` and how the UI edits it: decide in design.
