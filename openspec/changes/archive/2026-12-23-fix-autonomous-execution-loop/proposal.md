## Why

Overnight, 28 decompositions of previously blocked tasks produced 81 cards. Triage received the title and description but ignored why earlier attempts had failed and had to create children. When links were reversed, it kept creating consumers of a missing result while the producer never started. Triage needs to restore an executable plan using existing cards.

## What Changes

- Keep Blocked → Triage. Give the agent access to history, block reasons, orchestrator decisions, and relevant cards on the board. Replace mandatory splitting with the [Triage prompt](triage-prompt.md).
- Allow Triage to finish by correcting the original brief or links without creating children, even on a previously decomposed card. Preserve history and results. Create only genuinely missing, independent work. If the obstacle cannot be removed, return the card to Blocked without restarting it on the same notification.
- Repair the graph atomically. The consumer waits in To Do for its producers, regardless of how the links were created. The Ready rule remains unchanged: all direct children must be Done or Archived. Children do not wait for their parent. Do not add `dependsOn`, another column, or orchestrator commands for replanning.
- Let the orchestrator request a separate worktree when creating a card, and share that copy with descendants. If parents have different worktrees, start in the first parent's copy and expose the other paths. Allow an agent to request a resource lock on behalf of a parent. Competing work waits in To Do without occupying a worker slot. Ownership survives restarts and ends when the owning group has no remaining active card, including after Done, archive, or deletion of the last member. Do not infer exclusivity from the task type.
- Distinguish provider failures, quota exhaustion, and requests for human input. Return confirmations, created IDs, and errors to agents instead of the full board state. Keep the current session turn, idle and gone-session handling; do not add a separate background-run tracker in this change.

## Capabilities

### New Capabilities

- `resource-locks`: acquisition on behalf of a parent, sharing within its tree, waiting, and release.
- `root-worktree`: requesting a working copy at card creation and sharing it with descendants.

### Modified Capabilities

- `triage-orchestration`: recovery based on history, clarification without splitting, reuse of existing children, and duplicate prevention.
- `card-dependencies`: correcting link direction and promoting waiting consumers independently of the decomposition marker.
- `block-unblock`: distinguishing a comment from resolution of an obstacle or a return to Blocked with an unresolved issue.
- `board-dispatcher`: admitting returning Triage cards, checking the graph and resource availability before dispatch, and avoiding repeated handling of an unchanged cause.
- `agent-board-tools`: Triage access to context and safe graph edits, `kanban_acquire_lock`, and compact write results.
- `board-service`: applying repairs without intermediate dispatch or repeated delivery of the same recovery trigger.
- `board-persistence`: persisting resource ownership, waits and worktree bindings while reading existing boards.
- `session-start`: passing the working copy, previous results, and corrected brief to the worker.
- `session-turn-review`: handling infrastructure failures separately from requests for user input.

## Impact

This affects the domain model and events, board storage, dispatcher, session handling, OpenCode plugin, and display of wait reasons. **BREAKING**: callers that read the entire board from successful tool writes must switch to targeted reads. Compact agent responses do not require reducing the board data available to the UI.

The prompt describes the intended behavior. Before enabling it, support leaving Triage without new children and reading and atomically repairing existing links. Today, `kanban_clarify` alone leaves the card in Triage. Test the anonymized scenarios in [brainstorm.md](brainstorm.md) without writing to the live board.
