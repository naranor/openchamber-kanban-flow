## Why

The board can finish work and the person who asked still hears nothing. The completion summary and attachment files stay on the card. G26 is that missing turn. D6 is already true: plugin execute receives `sessionID`, and writes forward it as `callerSessionId`. This change records that session, subscribes it to the root and its subtree, and sends one restart-safe turn when the root is done and when a card in the tree is blocked.

## What Changes

**Origin on agent create**
- From: `callerSessionId` is used only for the worker gate. Created cards do not remember who asked.
- To: a non-blank caller on `createCard` or `createCardGraph` is stored as `originSessionId`. A card whose parents are not already in an origin tree becomes a subscription root. Descendants keep that same origin. A worker session does not replace it.
- Reason: D6=A. The customer session is the caller of the create, not the later worker.
- Impact: non-breaking for UI apply that omits `callerSessionId`. Mixed origins throw `Origin sessions differ` and do not write.

**Delivery**
- From: no `sessions.send` back to the creating session.
- To: one turn on root `done` (summary when `card.completed` carries it, plus root attachment paths) and one turn on `blocked` or awaiting-input, including the park when `dispatchFailureLimit` is reached. Claimed event seqs are saved before send.
- Reason: G26. Acceptance is one turn for root done and one turn for blocked, with no second turn after restart.
- Impact: non-breaking for boards with no subscription. Send uses the existing session control port.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `agent-board-tools`: create and create-graph record the caller as the origin subscription. No new tool argument.
- `board-service`: after catalog save and on open, plan origin turns and `sessions.send` once per claimed event.
- `board-persistence`: round-trip `originSessionId`, `originSubscriptions`, and `originDeliveredSeqs`.
- `card-attachments`: done turns list containment-checked absolute paths for the root card's attachments.

## Impact

`src/domain/board.ts`, `src/domain/agentGraph.ts`, `src/domain/events.ts`, `src/store/boardRepository.ts`, `src/service/app.ts`, a new `src/service/originDelivery.ts`, and service tests. The plugin already sends `callerSessionId`. No new manifest capability. No worktree. No push. W8 is out of scope.
