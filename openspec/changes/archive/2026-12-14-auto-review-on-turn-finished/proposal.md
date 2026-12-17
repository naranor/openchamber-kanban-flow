## Why

A card whose agent has finished stays in Running: the host shows `Activity: idle · Outcome: completed`, but nothing moves the card on session end, and the start prompt never tells the agent to call `kanban_*`. The board then misreports finished work and the occupied Running slot stalls the dispatcher queue. The fix must work with no UI open, so the service must react to the host's session events.

## What Changes

**Session end moves the card (service-side)**
- From: session end never changes the card column; only an explicit Complete / Review / Block command does.
- To: the service subscribes to OpenChamber `contributes.sessionEvents` (`turn-finished`, `turn-failed`, with content). On `turn-finished` with a non-blank reply, a `running` card moves to Review with the reply as summary. On a blank reply, or on `turn-failed`, `blockCard` runs with an explicit reason text. A `blockCard` call with the same reason as the card's prior block reason routes to Triage (existing anti-loop in `block-unblock`).
- Reason: the user requires finished cards to leave Running automatically, with the UI closed.
- Impact: no new domain command or wire type. Goal cards (`goal === true`) and subagent sessions are skipped. Visible side effects, all existing semantics: Review closes the run attempt as `abandoned`, Blocked closes it as `blocked`, a freed Running slot wakes the dispatcher, an auto-block raises the unread badge only when the card lands in `blocked` and a panel is mounted (a repeat reason lands in `triage` with no badge). A card with open direct parents cannot enter Review, so a `turn-finished` for it goes to Blocked instead.

**Manifest and service route**
- From: `contributes` has `sessionControl: { content: true }` and no `sessionEvents`; the service has no session-events route; living specs still say `sessionControl: {}`.
- To: add `contributes.sessionEvents: { events: ['turn-finished','turn-failed'], content: true }` and a Bearer-authenticated route at the SDK constant `SESSION_EVENTS_PATH` (`/session-events`; no `/v1` prefix, fixed by the host contract). Specs are corrected to `sessionControl: { content: true }`.
- Reason: the only host-documented push channel that works with no window and carries the reply and error text.
- Impact: `capabilities` and `APPLY_TYPES` (37 entries in code) do not change; `main.ts` is not changed; `engines.openchamber` stays `>=2.8.0` (the first host release with `sessionEvents` is not stated in the SDK docs; the user confirms the floor). User-visible: the package must be re-approved after upgrade, and until then no events arrive.

**Narrowed living text**
- From: "Session end MUST NOT change the card's column / mutate the card" (running tile, live-board, session-start).
- To: the guest session projection still never applies a board command; the service moves the card on terminal turn events, goal cards excluded.
- Reason: two layers (guest display vs service mutation) now have different rules.
- Impact: spec wording only. The `live-board` Purpose line is not a requirement and is reworded by hand at the sync step.

## Capabilities

### New Capabilities
- `session-turn-review`: service handling of `turn-finished` / `turn-failed`: card lookup by session id on non-archived boards (zero matches → silent ignore, several → ignore with a log), silent skips for other event types and subagent sessions, goal / non-`running` skips, `turn-finished` without `content` skipped with a log, Review or Blocked outcome, the exact reason texts, Blocked instead of Review when open direct parents exist, status codes (`{ ok: false }` only for a failed catalog read or board write), one write and one `board-changed` emit, log hygiene, and the accepted host-contract limits.

### Modified Capabilities
- `board-columns`: running-tile requirement limited to the guest projection; the manifest requirement now states `sessionControl: { content: true }` and `sessionEvents`.
- `live-board`: the live-status requirement and the goal-judge requirement limited to the guest session registry.
- `session-start`: "Session terminal outcome MUST NOT ... mutate the card" and its scenario limited to the guest projection.
- `board-service`: manifest keys (`sessionControl: { content: true }`, `sessionEvents`) and Bearer on `POST /session-events`.
- `board-dispatcher`: new requirement that the service-initiated `requestReview` / `blockCard` move wakes claim+stale.

## Impact

- Code: `package.json` manifest; `src/service/sessionEvents.ts` (new: SDK parse + pure plan `parseSessionEvent`, `planSessionEvent(event, board, card)`, exported reason constants); `src/service/app.ts` (route and handler); `service/main.js` rebuilt with `bun run build` and committed in the same change.
- Tests: `tests/manifest.test.ts` (SDK-parsed `sessionEvents`, `requestedGuestCapabilities` includes `transcript`, `toPublicSessionEvents`, engines floor); `tests/service.test.ts` 401 list gains `/session-events`; new service tests for: Review, Blocked (empty reply), Blocked (`turn-failed`, with and without content, blank type / message), open-parents Blocked, ignore cases (other event type, subagent, goal, not running, no card, ambiguous match on one board and across boards, archived board, `turn-finished` without `content`), project fields not compared, same-reason repeat to Triage, one write and one emit, wake observed as a waiting ready card starting after `flushDispatcherPasses`, answer not delayed by a pending start, 400 on unparsable bodies, 401 without Bearer, `{ ok: false }` on catalog-read and write failure with a 5000-character message cut, emit failure and domain throw answering `{ ok: true }`, 64 000-character reply round trip. Existing source scans (session-API identifier bans, `host.generate`, `sessions.start` placement, `APPLY_TYPES` count) stay green. `bun run check` (lint, types, tests, build, `verify:manifest`) stays green.
- Dependencies: no new packages; uses SDK `readSessionEventRequest`, `SESSION_EVENTS_PATH`, `SESSION_EVENT_ERROR_MAX`.
- Accepted limits (host contract and scope): at-most-once delivery; start race when a very fast first turn ends before the card is committed; user-stopped turns emit nothing; isolated-space sessions are not delivered; 10 s delivery timeout; every finished turn of a multi-turn session moves a `running` card; first committed command wins against the agent's own in-flight `kanban_*` call; Review raises no badge. Follow-ups, not in scope: start-prompt instruction to call `kanban_*`, catch-up sweep, auto-move marker.
