## Why

A blocked card is a dead end. The session that was running it is cleared, and any session can still call kanban_unblock or move a card it does not own. Nobody records a decision or reassigns the project, and an agent question always waits for a person even when the board should answer from an explicit setting. This change applies locked D7: a running-card session is a worker with a short write allowlist, every other session is an orchestrator, and read stays open. An orchestrator resolves needs_input and dependency, and idle diagnostics list blocked cards.

## What Changes

**Write role**
- From: every session receives every kanban tool, including `kanban_unblock` and `kanban_move` of any card.
- To: a session that is `assigneeSessionId` on one `running` card is a worker and may only write that card or its children. It cannot unblock or resolve. A session with no running card is an orchestrator and keeps every write. Read tools stay open for both.
- Reason: D7=A cancels owner decision 7 for writes and keeps read for the assembler.
- Impact: breaking for a worker that called `kanban_unblock` or moved a foreign card. UI apply without `callerSessionId` is unchanged.

**Blocked resolver**
- From: only `unblockCard` leaves `blocked`, with no decision and no project change.
- To: `resolveBlockedCard` / `kanban_resolve_blocked` clears `needs_input` or `dependency`, stores a decision comment, optionally sets the project, drops a leftover session id, and wakes claim.
- Reason: G20. A block without a resolver never starts again.
- Impact: non-breaking. `unblockCard` behavior is unchanged. `capability` is not resolved by this command.

**Agent ask policy**
- From: `question-asked` and `permission-asked` always park the card, and the poller resumes it when the session is `busy`.
- To: omitted policy keeps that behavior. `stop` parks and does not resume. `auto-answer` answers from stored permission decision and question message, or parks with a comment when the ask cannot be answered.
- Reason: G21. Empty must not invent an answer.
- Impact: manifest `sessionControl.answers` becomes true. `capabilities` is unchanged.

**Idle diagnostics**
- From: `kanban_diagnostics` reports only why `ready` cards do not start.
- To: each blocked card adds a reason the orchestrator can read.
- Reason: G27 extended for the orchestrator.
- Impact: non-breaking addition to the reason list.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `agent-board-tools`: role gate, `kanban_resolve_blocked`, show `completionSummary`, protocol lines.
- `block-unblock`: `resolveBlockedCard`.
- `waiting-input-session-resume`: `agentAskPolicy` on ask events and the poller.
- `board-dispatcher`: blocked idle reasons and the ask-policy settings fields.
- `board-service`: `sessionControl.answers`.
- `board-columns`: the same manifest object.
- `goal-loop`: the same manifest object on the last-reply requirement.
- `session-turn-review`: manifest scenario includes `sessionAnswers`.

## Impact

`src/plugin/index.ts`, `src/plugin/intakeTools.ts`, `src/domain/board.ts`, `src/domain/dispatchIdle.ts`, `src/service/app.ts`, `src/service/sessionEvents.ts`, `src/service/waitingInputPoller.ts`, `src/service/hostSessions.ts`, `src/ui/boardDispatcherSettings.ts`, `package.json`, and the tests that lock tool ids, manifest `sessionControl`, idle reasons, and ask events. No new capability string. No worktree. No push.
