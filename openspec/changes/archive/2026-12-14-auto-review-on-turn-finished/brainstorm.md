## Design Summary

A card in `running` stays there after its agent finished: the host shows `Activity: idle · Outcome: completed`, but nothing moves the card. Two causes: (1) the start prompt never tells the agent to call `kanban_complete` / `kanban_request_review`; (2) slice 16 deliberately made session end a display-only fact (Alternative B "auto-complete" was rejected there because it would invent summary/handoff).

Locked product decisions (user, this session):

1. When the agent's turn finishes, the `running` card MUST move to **Review** automatically.
2. `summary` for Review = the agent's **last reply** from the session. Empty reply → card goes to **Blocked** and shows an error text (through `blockReason`).
3. Everything MUST work **with no UI open**. The actor is the **service** (`keepRunning`), not the guest panel/page.
4. Failed turn (`turn-failed`) → **Blocked**, error text as block reason.
5. Goal cards (`goal === true`) are **not touched**, for both events; goal-loop owns their lifecycle.

Derived (not stated by the user, taken from existing precedent): block type for both blocked outcomes is `needs_input` (same as dispatcher parking and judge-unreachable paths).

Mechanism: OpenChamber manifest contribution `contributes.sessionEvents` (`events: ['turn-finished','turn-failed']`, `content: true`). OpenChamber posts `POST /session-events` (service bearer) for every project with no window open. With `content: true` the body carries `content.reply` (≤ 64 000 chars, `replyTruncated`) for `turn-finished` and `content.error { type, message }` for `turn-failed`.

Manifest facts (verified in SDK 2.8.x docs and parser):

- `sessionControl: { content: true }` is already declared and already yields the `transcript` grant. `capabilities` array does NOT change. `sessionEvents` needs `contributes.service` (present).
- Approving the package is the subscription. The grant scope records the event list and the content flag, so after upgrade the user MUST re-approve; until then no events arrive.
- `engines.openchamber` stays `>=2.8.0`. The SDK docs do not name the first host release with `sessionEvents`, so this floor is unverified and is an Open Question for the user. A manifest test using the SDK parser proves the key parses and asserts the chosen floor.

Service handler (new route `POST /session-events` in `createServiceApp`):

1. Route path is the SDK constant `SESSION_EVENTS_PATH` (`/session-events`, no `/v1` prefix: fixed by the host contract). Bearer is checked first, like every other route (401 otherwise). Body → `JSON.stringify(request.body)` → SDK `readSessionEventRequest`; absent or unparsable → HTTP 400. `main.ts` is not changed (the host always sends valid JSON). SDK calls live in a new `src/service/sessionEvents.ts` (parse + pure plan `event, card → command | ignore`); `app.ts` receives the parsed type.
2. Every outcome other than a failed catalog read or board write answers HTTP 200 `{ ok: true }`: unknown session, subagent session, goal card, wrong column, missing catalog document, duplicate match. `{ ok: false, error }` (HTTP 200) is returned only for a failed catalog read or persistence write, because the host drops all events of the service for 30 s after any failed delivery (documented delivery contract).
3. Ignore, silently, event types other than `turn-finished` / `turn-failed` and events with `session.parentId !== null` (subagent sessions). `project.directory` is deliberately not used for filtering.
4. Inside ONE `enqueue` step: open catalog, find cards on non-archived boards with `columnId === 'running'` and `assigneeSessionId === event.session.id`. Zero matches → ignore silently (the host sends every session's events, so a log would be noise). More than one match → ignore and `console.error` (ambiguous; nothing is moved). Exactly one with `goal === true` → ignore.
5. Choose the command with explicit constants (exact texts live in the spec, not inline):
   - `turn-finished` with `content` and non-blank `reply` → `requestReview { id, summary: reply, nowIso }`.
   - `turn-finished` with `content` and blank `reply` → `blockCard { reason: EMPTY_REPLY_REASON, blockType: 'needs_input' }`.
   - `turn-finished` with no `content` → ignore, `console.error` (no transcript grant; absence of `content` is not an empty reply).
   - `turn-failed` with `content.error` → `blockCard` with reason `Agent turn failed: ` plus the non-blank trimmed values of `error.type` and `error.message` joined by `: `, `blockType: 'needs_input'`. `turn-failed` does not branch on parents.
   - `turn-failed` with no `content` → `blockCard { reason: TURN_FAILED_REASON, blockType: 'needs_input' }`.
6. If a `turn-finished` card has open direct parents (checked with `openParentsOf` before the command, no catch-and-retry), run `blockCard` with the "direct parents are open" text instead of `requestReview`. A failed catalog read (`openCatalog()` rejecting for any reason) or board write → `{ ok: false, error }`; an unexpected domain throw or a failed `emit` after a committed write is logged and answers `{ ok: true }`.
7. Apply through `applyBoardCommand` and the existing board write helper, NOT through `apply()`; `APPLY_TYPES` does not change. Emit `kanban-flow.board-changed` exactly once per successful write, and call `schedulePass(slug, wakeModeAfterApply(type, before, after))` so the freed running slot lets the dispatcher claim the next ready card.

Existing domain behavior reused, no new domain command: `requestReview` closes the open run attempt as `abandoned` with the reply as summary and emits the existing review events; `blockCard` closes it as `blocked` with the reason, and same-reason repeat routes to `triage` per block-unblock anti-loop (accepted, see Key Decisions).

## Alternatives Considered

### Alternative A: Only fix the start prompt (tell the agent to call `kanban_*`)

- **Approach**: Extend `buildSessionStartPrompt` so the agent ends with `kanban_request_review` / `kanban_complete` / `kanban_block`.
- **Pros**: No new host surface; agent chooses the right outcome with its own summary.
- **Cons**: Still leaves the card in `running` whenever the agent ignores or forgets the instruction. The user's complaint is exactly that a finished card must not stay in Running.
- **Why not chosen**: Not a guarantee. A good complement, recommended as a follow-up; out of scope here.

### Alternative B: Guest (panel/page) moves the card on `onSessions` `completed`

- **Approach**: In `boardReady`, when the matched session reports `outcome: 'completed'`, call `requestReview` with the last reply, plus mount catch-up.
- **Pros**: No manifest change; reuses the live session registry.
- **Cons**: Works only while a surface is open; the user explicitly requires operation with the UI closed. Duplicates move logic in the guest.
- **Why not chosen**: Violates "works even if the UI is not displayed".

### Alternative C: Service polls `sessions.status` on a timer

- **Approach**: A timer in the service calls `host.sessions.status` / `lastReply` for every running card.
- **Pros**: No new manifest contribution.
- **Cons**: Needs an invented poll interval (forbidden without approval); wasteful; racy against the first turn.
- **Why not chosen**: `no-unapproved-limits`; push is available.

### Alternative E: OpenCode plugin event hook

- **Approach**: The existing OpenCode plugin (`contributes.opencodePlugin`) listens to OpenCode session events and calls the service.
- **Pros**: Runs without a window.
- **Cons**: The plugin would have to re-derive "turn really finished" itself (subagents, open permissions, forms, user-stopped turns) and fetch the reply text on its own; no documented host contract for either. Adds a second path into the service.
- **Why not chosen**: `sessionEvents` is the documented, host-gated contract that already settles those cases and carries `reply` / `error`.

### Alternative D: Service handles `contributes.sessionEvents` (chosen)

- **Approach**: As in the Design Summary.
- **Pros**: Push, no timers, no UI needed, carries the reply text and the error text, works in every project.
- **Cons**: One new manifest contribution and a re-approval; delivery is at-most-once.
- **Why it won**: The only option that satisfies "no UI, no timers, real summary".

## Agreed Approach

Alternative D. The service is the sole place that reacts to session end. The domain gets no new command. Living text "Session end MUST NOT change the card's column" is narrowed: the **guest session projection** still never applies a board command; the **service** moves the card on `turn-finished` / `turn-failed` per this change (goal cards excluded).

Delta specs (named so nothing is missed): new `session-turn-review`; MODIFIED `board-columns` (running-tile requirement; also the manifest requirement that still says `sessionControl: {}` while the code and tests use `{ content: true }`, now with `sessionEvents`), `live-board` (the live-status requirement and the goal-judge requirement are limited to the guest registry; the Purpose line is not a requirement and is reworded by hand at sync), `session-start` ("Session terminal outcome MUST NOT ... mutate the card" limited to the guest projection), `board-service` (manifest keys incl. `sessionEvents` and the corrected `sessionControl`, Bearer on the new route), `board-dispatcher` (wake after the service-initiated move). `goal-loop` keeps "session outcome alone MUST NOT change columns" for the guest and is unchanged. `run-history` and `block-unblock` get no new requirements: the change reuses existing rows, and the `session-turn-review` scenarios restate the visible consequences (attempt closes `abandoned` / `blocked`, same-reason repeat routes to `triage`). `openspec/goals/` holds no files for this repo; there is no conflict.

## Key Decisions

- Event types: exactly `turn-finished` and `turn-failed`.
- Review summary = `content.reply` verbatim, same non-blank rule as `requestReview`. When `replyTruncated` is true the stored summary is the truncated reply with no extra marker (no invented text). Reply size is stored as received; no extra cap is introduced.
- The run attempt closes as `abandoned` via existing `requestReview` semantics even though the work finished. Accepted: reusing the existing command is the smallest change; a `completed` attempt would need summary/handoff the host does not give.
- Repeated identical block reason routes the card to `triage` (existing anti-loop). Accepted as the intended safety net, not worked around with unique reason text.
- Agent already moved the card itself (`kanban_complete`, `kanban_request_review`, `kanban_block`) before the event arrives → not in `running` → event ignored.
- Auto and manual/agent moves are not distinguishable in the event log; the block reason text identifies the auto-block cause. Accepted; an explicit "auto" marker is a possible follow-up.
- An auto-block raises the unread panel badge only when the destination is `blocked` and only while a panel is mounted; a repeat reason lands in `triage` with no badge.
- The reason texts and `needs_input` are derived by the implementer (not dictated by the user) and are listed as Open Questions in `design.md`.
- Hosts older than the feature drop `sessionEvents` silently; the floor value is an Open Question (see below).

## Open Questions

- First OpenChamber release with `contributes.sessionEvents` is not stated in the SDK docs. Default kept: `engines.openchamber >=2.8.0`; the user confirms against host release notes. Nothing else depends on the answer.

Accepted limitations (host contract and scope):

- **At-most-once delivery, no persistence.** If OpenChamber was down, the extension paused, or the 30 s backoff window was active, the event is lost and the card stays in `running`; manual Complete/Review still works. A user-stopped turn emits nothing, so such a card also stays in `running`.
- **Start race.** A very fast first turn (for example an immediate `turn-failed` from a bad model) may arrive before the card is committed with `assigneeSessionId`. It then matches no card and is ignored; the card stays in `running`. Mitigation is a catch-up sweep or an in-memory unmatched-event registry; the latter needs a size/lifetime limit and therefore a user approval. Recommended follow-up, NOT part of this change.
- **Isolated spaces.** Sessions inside isolated spaces are not delivered to extensions by the host yet; such cards stay in `running`.
- **Delivery timeout.** The host allows 10 s per delivery and drops all events of the service for 30 s after a failure. The handler awaits only the serialized board step and the write, and MUST NOT await `schedulePass` or any `sessions.*` call. A long step ahead in the same queue (for example a PR-check call inside another apply) can still exceed 10 s; accepted as a host-contract risk, no limit is invented here.
- **Race with the agent's own command.** If the agent's `kanban_complete` is mid-flight (for example awaiting PR checks) when `turn-finished` arrives, the card is still in `running` and the auto move happens first; the agent's later command then fails or re-completes per existing rules. First committed command wins.
- **Notifications.** Review does not raise the unread badge (only `done` / `blocked` moves do). A user with the UI closed sees a Blocked outcome in the badge, a Review outcome only on opening the board. Not changed here.
- **Multi-turn sessions.** Every finished turn moves a `running` card, including a turn that ends with a question to the user. The user returns the card from Review as today.
- **Start prompt.** Not changed here. Recommended follow-up: tell the agent to end with `kanban_complete` / `kanban_request_review` / `kanban_block` (Alternative A), so the agent can supply a real handoff.
