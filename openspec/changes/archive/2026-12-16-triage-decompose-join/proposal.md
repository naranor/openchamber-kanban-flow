## Why

A triage card is decomposed only while the panel is open and only when Auto-decompose is on, so a card created with the UI closed stays in triage. After decompose, the parent and the children block each other, and the parent never comes back to write a summary. This change starts that work from the dispatcher, lets the children run, and returns the parent to ready as the assembler.

## What Changes

**Triage agent session**
- From: guest `host.generate` runs only after `trackAutoDecompose` sees a new triage id while the surface is open and `autoDecompose === true`. Failures are not stored and are not retried.
- To: the dispatcher claims `triage` cards (create wake and service-start catch-up), starts `sessions.start` with a specify/decompose prompt, and leaves the column in `triage`. The agent uses `kanban_clarify` / `kanban_decompose`.
- Reason: D1=A. The service must not call a model.
- Impact: non-breaking for manual Specify/Decompose buttons. Guest auto-decompose is removed.

**Parent and child lock**
- From: every open parent blocks start and done, and unfinished children block the parent from `ready`.
- To: a parent that lists the child in `triageDecomposedChildIds` does not block that child. Other parents still block. The parent stays in `todo` until every direct child is closed.
- Reason: G11. Children must start while the parent waits.
- Impact: swarm cards are unchanged because they do not carry that marker.

**Join**
- From: closing children does not move the parent.
- To: the last child close moves a `todo` parent that has `triageDecomposedChildIds` to `ready`. The claim prompt includes an assembler section that names `kanban_show` on each child and `kanban_complete` with a summary.
- Reason: D8=A.
- Impact: non-breaking for cards without the marker.

**autoDecompose**
- From: omitted means off; `true` enables guest auto-decompose.
- To: the dispatcher does not read the key. The settings switch is removed. The key, command, and event still round-trip. The off switch for triage sessions is the existing unset `maxConcurrentRunning`.
- Reason: the flag must not be a silent default and must not stay a precondition.
- Impact: boards that omitted the key start triage agents once a cap is set. No new boolean is written.

**Failure**
- From: a failed auto path leaves the card in `triage` with no stored error.
- To: `triageAgentError` is stored and shown, the session is cleared, and a later claim pass may retry. `dispatchFailureLimit`, when set, still parks. Replay with the marker returns `triage_children_already_created` and creates no more children.
- Reason: G9 and the acceptance replay.
- Impact: new optional card fields. No new cap.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `triage-orchestration`: guest auto-decompose and the settings switch stop. Manual generate stays. The flag is not a dispatch condition.
- `board-dispatcher`: triage candidates, shared caps, triage prompt, create wake, stored error, retry, assembler prompt on the joined parent.
- `board-service`: session events for a triage-column session do not request review. The service still never calls a model. Successful decompose clears and best-effort stops the triage session.
- `card-dependencies`: `blockingOpenParentsOf`, child move to `ready` after the marker, join of the parent to `ready`.
- `swarm-template`: verifier and assembler stay on ordinary parent gates. The assembler prompt section is only for `triageDecomposedChildIds`.
- `board-persistence`: round-trip `triageAgentError` and `triageAgentPending`.

## Impact

- `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/dispatchIdle.ts`, `src/domain/index.ts`
- `src/service/dispatcher.ts`, `src/service/app.ts`, `src/service/triageWire.ts`, `src/service/sessionEvents.ts`
- `src/store/boardRepository.ts`
- `src/ui/boardReady.ts`, `src/ui/boardFilters.ts`, `src/ui/surfaceRenderer.ts`
- Tests for domain, dispatcher, service session events, store, and settings UI
- No new apply type. No model import under `src/service` or `src/plugin`. No worktree.
