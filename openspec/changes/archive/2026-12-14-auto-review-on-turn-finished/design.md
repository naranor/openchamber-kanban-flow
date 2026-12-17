## Context

Today a `running` card leaves `running` only through an explicit command (`kanban_complete`, `kanban_request_review`, `kanban_block`, manual UI, dispatcher stale release, goal judge). Session end is display-only: the guest paints `activity` / `outcome` from `onSessions` and never applies a board command (living text in `board-columns`, `live-board`, `session-start`). The start prompt does not tell the agent to call `kanban_*`, so a finished card stays in Running and holds a dispatcher slot.

The service (`src/service/app.ts`, `keepRunning: true`) already owns every board write: one serialized `enqueue`, `openCatalog`, `applyBoardCommand`, the single `writeDocument`, `options.emit(CHANGE_TOPIC)`, `schedulePass` + `wakeModeAfterApply`. `main.ts` is a thin Node HTTP shell that forwards `{ method, path, query, headers.authorization, body }` into `app.handle`; `handle` rejects with 401 before any routing when the Bearer does not match.

The host contract `contributes.sessionEvents` (SDK 2.8.2 installed) posts to `SESSION_EVENTS_PATH` (`/session-events`) with the service Bearer, one request per event, with no window needed. `turn-finished` fires after the session went idle with nothing waiting (no subagent, permission, form, goal or auto-review still driving it) and never for a user-stopped turn. With `content: true`, the body carries `content.reply` (+`replyTruncated`) or `content.error { type, message }`. Delivery is at-most-once, 10 s timeout. Any failed delivery (non-200, `ok: false`, an answer that does not parse, timeout) drops all events of that service for 30 s; the answer body must be exactly `{ ok: true }` or `{ ok: false, error }` and nothing else. The host sends every session's events of every project, so most events match no card.

## Goals / Non-Goals

**Goals:**
- A `running` card whose turn ended moves to Review (non-blank reply) or Blocked (blank reply, `turn-failed`) with the UI closed.
- Reuse existing domain commands and their side effects; no new `BoardCommand`, no new wire type, no `APPLY_TYPES` change (37 entries in code).
- Keep the host delivery contract safe: answer fast, never fail a delivery for an ordinary ignorable event.

**Non-Goals:**
- Changing the start prompt (follow-up).
- Catch-up sweep, in-memory unmatched-event registry, retry, timers (each would need an approved limit).
- Moving goal cards or subagent sessions.
- Marking auto moves in the event log, extra comments, raising the badge on Review.
- Touching guest code: the guest projection stays display-only.
- Touching `main.ts` request-body handling: the host always sends valid JSON, and malformed-body behavior of other routes is a separate concern.

## Decisions

**D1. Service-side `sessionEvents`, not guest or plugin.** The only documented push channel that works with no window and carries reply/error text. Guest-only misses a closed UI; a timer needs an unapproved interval; the OpenCode plugin would have to re-derive "turn really finished" and fetch the reply without a contract. Chosen: manifest `sessionEvents: { events: ['turn-finished','turn-failed'], content: true }`.

**D2. Manifest.** `package.json` `openchamber.contributes` gets `sessionEvents` beside `service`. `sessionControl: { content: true }` stays and already yields the `transcript` grant, so `capabilities` does not change. The SDK parser requires `contributes.service` (present) and accepts `sessionEvents` only as `{ events: 1..8 distinct types, content?: true }`. A host that predates the key drops it silently, so a floor is needed. `engines.openchamber` stays `>=2.8.0`: the docs do not name the first host release that has `sessionEvents` (they put `waits`, documented "like session events", at `>=2.7.1`). Recorded in Open Questions for the user; `manifest.test.ts` asserts the value so a change is deliberate. A manifest test also runs the SDK parser, checks `toPublicSessionEvents` and that `requestedGuestCapabilities(contributes)` includes `transcript`. Re-approval after upgrade is documentation, not a testable requirement.

**D3. Module split.** New `src/service/sessionEvents.ts` owns everything SDK-specific and pure. It never writes files and does not import `node:fs`.

- `parseSessionEvent(body: unknown) → GuestSessionEventRequest | undefined`: `undefined` or non-object body → `undefined`; otherwise `readSessionEventRequest(JSON.stringify(body))`. The SDK checks only that `content` is an object whose `type` equals the event type; it does not check `reply` / `error` shapes.
- `HANDLED_EVENT_TYPES = ['turn-finished', 'turn-failed']` and `isHandledEventType(type)`: the route's silent pre-filter. `findRunningCardsBySession(catalog, sessionId)`: matches on non-archived boards by session id only. `commandForPlan(plan, cardId, nowIso)`: builds the `requestReview` / `blockCard` command (block type from `AUTO_BLOCK_TYPE`).
- `planSessionEvent(event, board, card) → SessionEventPlan` with `{ kind: 'ignore-logged'; message }`, `{ kind: 'review'; summary }` or `{ kind: 'block'; reason }` (callers pass handled event types only; there is no silent-ignore kind because the pre-filter already did that). It may throw on an inconsistent board (a dangling parent id); the route catches that. Outcome table:
  - `turn-finished` without `content`, or with a non-string `reply` → `ignore-logged` (no transcript grant; absent content is not an empty reply).
  - `turn-finished`, `reply.trim() === ''` → block with `EMPTY_REPLY_REASON`.
  - `turn-finished`, non-blank reply and `openParentsOf(board, card.id).length > 0` → block with `Cannot move card to Review while direct parents are open: ` plus the parents as `"<title>" (<id>)` joined by `, ` (same shape as the domain text; `formatCardRef` is not exported). No catch-and-retry; the pre-check decides.
  - `turn-finished`, non-blank reply, no open parents → review with `summary = reply` verbatim.
  - `turn-failed`: reason is `Agent turn failed: ` plus the non-blank trimmed values of `error.type` and `error.message` joined by `: `; both blank, or `content` / `content.error` absent or malformed → `TURN_FAILED_REASON`. `turn-failed` does not branch on parents. A plan never yields a blank `reason` or `summary`.
- Exported constants: `EMPTY_REPLY_REASON = 'Agent finished its turn with an empty reply'`, `TURN_FAILED_REASON = 'Agent turn failed'`, and the prefix `'Agent turn failed: '`. They are derived texts (see Open Questions), spelled out in the `session-turn-review` spec, never inlined at call sites. No truncation is applied to `reply` or `error.message` (a cap would be an unapproved limit).

`app.ts` imports `parseSessionEvent`, `isHandledEventType`, `findRunningCardsBySession`, `planSessionEvent`, `commandForPlan` from `sessionEvents.ts` and `SESSION_EVENTS_PATH` / `SESSION_EVENT_ERROR_MAX` from the SDK barrel. `service/main.js` must still contain no `from "@openchamber/sdk"` after `bun run build` (`verify:manifest`). Identifiers, constant names and comments in `sessionEvents.ts` avoid `startSession|openSession|listSessions|onSessions|listProjects|listWorktrees|host.generate`. No second function named `writeDocument` is added.

**D4. Handler algorithm.** The route is wrapped so that `handle` for it never rejects.

1. `handle` order is unchanged: `authorized` first (401), then routing. The route is `request.method === 'POST' && request.path === SESSION_EVENTS_PATH`.
2. `parseSessionEvent(request.body)`: `undefined` → 400 `{ error }`.
3. Pre-filter without a log: `event.type` not in `turn-finished` / `turn-failed` → 200 `{ ok: true }`; `session.parentId !== null` → 200 `{ ok: true }`.
4. In one `enqueue` step: `openCatalog()`; `undefined` document → 200 `{ ok: true }`. Candidates = pairs `(entry, card)` over every non-archived board with `card.columnId === 'running'` and `card.assigneeSessionId === event.session.id`. The session id is the only key (`assigneeProjectId` and `project.directory` are not compared). 0 → 200 `{ ok: true }` with no log (the host sends all sessions' events, so a log would be noise). >1 → `console.error`, 200 `{ ok: true }`. Exactly 1 with `card.goal === true` → 200 `{ ok: true }`.
5. `planSessionEvent(event, entry.board, card)`. `ignore-logged` → `console.error`, 200 `{ ok: true }`. A throw from planning (for example a dangling parent id) is handled like a domain throw in step 6.
6. `review` → `applyBoardCommand(entry.board, { type: 'requestReview', input: { id, summary, nowIso } }, entry.events.length)`; `block` → `{ type: 'blockCard', input: { id, reason, blockType: AUTO_BLOCK_TYPE, nowIso } }` (`AUTO_BLOCK_TYPE = 'needs_input'`, exported from `sessionEvents.ts` next to the reason constants). `blockCard` rules apply unchanged: the same reason at `blockRetryCount >= 1` lands the card in `triage`. An unexpected throw from planning or from the domain command writes nothing, logs `console.error` with the thrown `Error.message` and answers 200 `{ ok: true }` (no re-delivery exists, and `ok: false` would mute unrelated events for 30 s).
7. Persist inline like `applyGoalCommand`: `events = [...entry.events, ...outcome.events]`, a catalog with that entry replaced by slug, `writeDocument(catalog, false)`, then exactly one `options.emit(CHANGE_TOPIC, …)`. `writeBoardEntry` is not used (it re-reads the catalog and emits itself). Then, when `wakeModeAfterApply(type, before, after)` returns a mode (guard `!== undefined`, as in `applyGoalCommand`), `schedulePass(slug, mode)` with `type` the command actually applied; both commands return `claim+stale` through the default branch. `schedulePass` is not awaited and is still scheduled when `emit` failed, because the write is already committed and the Running slot is free.
8. Failure contract: `openCatalog()` rejecting for any reason (read, parse, legacy-migration write or its emit, orphan GC) or `writeDocument` rejecting → 200 `{ ok: false, error }` with `error` cut by `.slice(0, SESSION_EVENT_ERROR_MAX)` (host-contract limit); `options.emit` failing after a committed write → `console.error`, 200 `{ ok: true }` (state is saved); any other throw → `console.error`, 200 `{ ok: true }`. A legacy catalog migration inside `openCatalog` may emit once by itself; the "one emit" tests use an already migrated catalog.
9. The answer body has exactly the SDK shape, with no other keys. Status mapping: 401, 400 (unparsable event), 200 `{ ok: true }`, 200 `{ ok: false, error }`.
10. The handler awaits only the queue and the write, never `schedulePass` or any `sessions.*` call. Logs never contain `reply` or `error.message` from the event; they may contain `event.id`, `session.id` and thrown `Error.message` values.

**D5. Why not `apply()`.** `apply()` validates a public wire (`APPLY_TYPES`, input shape, PR-completion gate for done). The event comes from the host, not from a board client. Calling `applyBoardCommand` directly keeps the public wire and its 37-type contract untouched. `requestReview` has no PR gate (only done does).

**D6. Narrowed living text.** "Session end MUST NOT change the card's column" is not deleted; it is scoped: the guest session projection never applies a command, and the service applies per `session-turn-review`. Edited requirements (MODIFIED deltas): `board-columns` running tile and manifest, `live-board` live-status requirement and the goal-judge requirement (header kept on purpose, body limited to goal cards and the guest), `session-start` running detail, `board-service` manifest + Bearer list. `board-dispatcher` gets an ADDED wake requirement. The `live-board` Purpose line ("no board mutation on session end") is not a requirement and cannot be changed by a delta: it is reworded by hand during the sync step and listed in `tasks.md`. `goal-loop` "Session outcome alone MUST NOT change columns" is guest-scoped and stays unchanged. Stale `sessionControl: {}` text is corrected to `{ content: true }` in the same edits. Existing stale counts in living specs ("36", "thirty") are not part of this change; code and tests say 37.

**D7. Existing semantics reused and restated in `session-turn-review` scenarios (no new rules):**
- Review closes the open run attempt as `abandoned` with the reply as `summary` and sets `reviewSummary`; Blocked closes it as `blocked` with the reason.
- After Review or Blocked the card keeps `assigneeSessionId` (per `card-move`); a later event for that session is ignored only because the card is no longer in `running`. A new run through Start assigns a new session id, so old-session events do not match it.
- `blockRetryCount` and `blockReason` survive unblock and review, so a repeat of the same reason on a later run, even days later, routes to `triage`; this is the existing anti-loop and is accepted.
- The freed slot triggers `claim+stale` from `wakeModeAfterApply` (observable test: a waiting ready card starts after `flushDispatcherPasses`).
- The unread badge counts only moves into `done` or `blocked`, and only while a panel is mounted: an auto-block raises it only when the destination is `blocked`; a repeat reason lands in `triage` with no badge; Review never raises it; moves made with no panel mounted are cleared by the next mount's clear protocol.
- A `reviewSummary` / `runAttempts[].summary` of up to 64 000 characters is stored as received; `src/store` has only a non-blank check, so the round trip is unchanged.

## Risks / Trade-offs

- [Event lost (down, paused, 30 s backoff, user-stopped turn, isolated space)] → card stays `running`; manual Complete/Review remains. Catch-up sweep is a recommended follow-up.
- [Start race: a very fast first turn ends before `startCardSession` commits the session id] → event matches nothing and is ignored silently; recommend an unmatched-event registry later (needs an approved size/lifetime).
- [10 s delivery timeout behind a slow step in the shared queue, including the one-time orphan-GC pass on the first event after start] → accepted host-contract risk; the handler waits only on the queue and the write.
- [Any non-200 answer, including 400 for an event body this SDK version cannot parse (for example a wire bump), mutes all service events for 30 s] → accepted; 401 and 400 are used only for real contract violations, and `{ ok: false }` only for read/write failures.
- [Multi-turn sessions] → every finished turn moves a `running` card, including a turn ending with a question to the user. The user returns the card from Review as today.
- [Race with the agent's own in-flight `kanban_*` call] → first committed command wins.
- [Repeated empty-reply or same-error loops] → `blockCard` anti-loop routes the card to `triage` on the repeat; intended.
- [Long `error.message` or reply] → stored as is; no truncation is introduced without approval.
- [Review is silent, and no badge appears while no panel is mounted] → not changed here.
- [Package re-approval and unverified host floor] → re-approval once after upgrade; floor kept at `>=2.8.0` pending confirmation.

## Migration Plan

1. Ship manifest + service route + `sessionEvents.ts` + rebuilt `service/main.js` in one change; `bun run check` green.
2. On upgrade the user re-approves the package; events start flowing. Rollback = revert the commit; no stored data changes shape (no new fields, no new events).

## Open Questions

- First OpenChamber release with `contributes.sessionEvents` is not stated in the SDK docs. Default kept: `engines.openchamber >=2.8.0`. The user confirms against host release notes; only the floor value depends on the answer.
- The reason texts (`Agent finished its turn with an empty reply`, `Agent turn failed`, the `Agent turn failed: ` prefix, the open-parents text) and `blockType: 'needs_input'` are derived by the implementer from existing precedent, not dictated by the user. The user may reword them; they live in exported constants and the spec.
- Same derived-decision class: `turn-failed` without `content` blocks with `TURN_FAILED_REASON`, while `turn-finished` without `content` is ignored; an unexpected domain throw answers `{ ok: true }` with a log.
