## Why

A card that reaches Review waits for a person, and a goal card is judged only while a panel is open. With the UI closed, neither reaches `done`. The owner locked the review policy, an agent judge with no model in the service, and the existing PR gate.

## What Changes

**Review policy**
- From: no board setting. Review never starts a session and never approves itself.
- To: `reviewPolicy` is `human`, `auto-approve`, or `agent-review`. Omitted means `human`.
- Reason: D4=A.
- Impact: boards that omit the key keep today's wait.

**Agent review and auto-approve**
- From: `approveReview` is a human or plugin call. Reject can target triage, todo, or ready, and nothing restarts the worker by itself unless something else wakes claim.
- To: `auto-approve` approves a review card that has no PR field. `agent-review` starts a session on that card. The session approves or rejects to `ready`, and claim starts the worker again.
- Reason: G19. Acceptance is `running → review → done` without a person.
- Impact: `human` is unchanged. PR-field cards are not auto-approved and are not claimed.

**Goal judge**
- From: the panel calls `host.generate`. `match` does not change the column. Worker turns on `goal === true` are ignored.
- To: a worker `turn-finished` with a reply marks the card. The dispatcher starts a judge session. `kanban_goal_verdict` applies the living judge. `match` completes or requests review by policy.
- Reason: D1=A and G22.
- Impact: the service still does not call a model. Ask events and `turn-failed` on a goal worker stay ignored.

**PR gate**
- From: production checks are inaccessible, so a contracted card cannot reach `done`.
- To: that path stays. Policy shortcuts do not call it for those cards.
- Reason: D10=A and G23.

**Worker protocol**
- From: the start prompt names complete, request-review, and block.
- To: it also says to `kanban_complete` when a waiting child title starts with `QA:` or `Release:`.
- Reason: G24.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `review-approval`: policy values, auto-approve, and the reviewer session's approve and reject-to-ready.
- `review-handoff`: request-review still writes `workReport`, then auto-approve may leave review in the same result.
- `session-turn-review`: a goal worker's non-blank `turn-finished` marks a judge instead of being a no-op; a review-agent session is a match.
- `goal-loop`: judge session, `kanban_goal_verdict`, and `match` moves by policy. Panel generate stays.
- `board-dispatcher`: policy setting, review claim, judge claim, shared cap and failure counter.
- `session-start`: protocol sentence for waiting QA and release children.

## Impact

- `src/domain/board.ts`, `src/domain/goalLoop.ts`, `src/domain/index.ts`, `src/store/boardRepository.ts`
- `src/service/dispatcher.ts`, `src/service/app.ts`, `src/service/sessionEvents.ts`
- `src/plugin/index.ts`, `src/ui/boardDispatcherSettings.ts`
- Tests for settings, claim, session events, goal verdict, PR boundary, and the start prompt
- No new timer, no new numeric limit, no `host.generate` in the service, no worktree
