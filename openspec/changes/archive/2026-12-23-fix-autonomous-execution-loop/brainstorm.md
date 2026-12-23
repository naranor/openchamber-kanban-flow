## Design Summary

Keep the existing **Blocked → Triage** path. When a card returns to Triage, the agent must determine why work stopped and correct the brief or the graph so work can continue. Creating children is not a measure of success.

During the overnight run on December 23, 2026, all 81 new cards on the Default board came from 28 decompositions of previously blocked cards. In one case, a worker reported five missing files. The orchestrator agreed that the worker should wait but unblocked the card. Triage assigned a child the same measurement with the same five missing inputs. A reversed link had made the producer of one input wait for its own consumer.

Causes in the current contract:

- `buildTriageAgentPrompt` in `src/domain/board.ts` instructs the agent to use only the title and description, invent missing details, and always split the task. The prompt omits the block history and the orchestrator's decision.
- `expandSpecifyTriageCard` in `src/service/triageWire.ts` leaves the card in Triage. Ordinary decomposition requires new children and cannot just repair links to existing cards.
- `listTriageClaimCandidates` skips previously decomposed cards, while `joinDecomposedParents` promotes only parents with a decomposition marker. Changing the prompt alone cannot fix this.

## Alternatives Considered

### A. Return the original card to Ready on unblock

This is simple and preserves the card ID. Rejected because a worker facing unchanged conditions would repeat the failed attempt.

### B. Introduce new orchestrator commands for recovery

Separate actions for resuming, revising, and delegating would make the orchestrator's intent explicit. Rejected because they duplicate the purpose of Triage and leave the mandatory split in place.

### C. Fix the existing Triage and graph handling

Triage uses evidence from the previous attempt and can repair the original card without creating another one. This requires coordinated changes to agent instructions, tools, service validation, and state transitions. We chose this approach because it addresses the cause of repeated work while preserving the board model.

## Agreed Approach

When a card returns to Triage, the agent reviews the requested deliverable, block reason, previous attempts and outcomes, comments, orchestrator decisions, parents, children, and relevant producers. It separates completed work from missing work. The search for a producer must extend beyond current children: the right card may be a parent, a sibling, or not yet linked.

| Situation | Triage outcome |
| --- | --- |
| The brief is wrong and the correction is known | Correct the same card, preserve its history, and explain the change. If the obstacle is gone and the start conditions are met, finish Triage without new children. |
| The required result already exists | Reuse the verified result from the existing card. Do not assign the same work again. |
| A producer exists but has not finished | Repair the links. The consumer waits in To Do; the producer can work regardless of the consumer's status. |
| A distinct piece of work is missing that would remove the obstacle | Create only the missing subtask with its own verifiable result. Link it to the consumer. |
| There is no evidence-backed way forward | Return the card to Blocked and explain what is missing. Do not start another cycle for the same reason. |

Rewording the original task, rechecking the same missing inputs, or copying the assignment to a descendant does not remove the obstacle. If the only conclusion is to keep waiting, a comment is sufficient; do not unblock the card. Another notification about the same unresolved obstacle is not a change in conditions.

## Key Decisions

### Cards and dependencies

- Preserve the card ID, original goal, deliverable type, attempt history, comments, and completed work. Do not introduce `resume`, `revise`, `delegate`, or a separate replanning mechanism.
- Parent–child links are the sole source of execution order between cards. The producer is a child of the consumer. A parent is eligible for Ready only when all direct children are Done or Archived. An open parent does not prevent a child from starting or finishing.
- Do not add `dependsOn` or a Waiting column. Repairing a reversed link must neither create a cycle nor expose an intermediate state in which the dispatcher could start the consumer.
- Triage must also handle returning cards that already have children. Do not recreate an existing tree. A card waiting for producers in To Do must be able to continue when they finish, regardless of how the links were created.

### Parallel execution

- Each root task shares one worktree with its descendants. Independent roots use different worktrees.
- The agent explicitly calls `kanban_acquire_lock` with a resource key and `parentCardId`. The service verifies that the card belongs to the named parent's tree. No resource registry or preconfigured card metadata is required.
- The parent card owns the lock even while in To Do. Its descendants may use the resource. A competing card outside the tree waits in To Do without occupying a worker slot. Ending a child's attempt does not release the lock.
- The service releases a group's locks when no group card remains active, including Done, archive, or deletion of the last member, and rechecks waiting cards. Ownership survives a service restart.
- The service does not hardcode task, environment, or operation types. Other processes running in parallel do not by themselves prove a conflict or justify serializing the work.

### Other agreed scope

- Distinguish infrastructure failures, quota exhaustion, and genuine requests for human input. An infrastructure failure is not a reason to split the task.
- Use the actual outcome of the specific background run. An unrelated live process is not evidence that the intended run is still active.
- Return a compact operation result to the agent, including relevant errors and created IDs, instead of the entire board and event log on every write.

### Regression scenarios from the incident

- Five missing files, existing producers, and a reversed link: repair the links without duplicates or premature dispatch. Continue the original card after its producers finish.
- Redelivery of the same event while the cause persists: no new children, worker restart, or endless sequence of notifications and Triage runs.
- Correcting an atomic task's brief: exit Triage without a child copy. Genuinely missing independent work: create only the required producer.
- Two groups compete for a resource: finishing the first child does not give the other group the lock. When the last active card of the first group closes, recheck both resource availability and unfinished children. Independent work continues.
- Test a quota error, a failed background run, and a small write to a large board separately. Use anonymized fixtures rather than the live board.

## Open Questions

- How can the existing protocol distinguish new evidence about a block from redelivery, and which duplicates can the service detect without interpreting prose?
- A child should normally stay under one first-level tree. If parents have different worktrees, start in the first parent's copy and expose the other paths. Ownership of a lock still ends when the owning group has no remaining active card.
- For now the existing session turn, idle and gone-session mechanism is enough; a separate background-run tracker is deferred.
