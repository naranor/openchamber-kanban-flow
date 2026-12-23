## 1. Preserve recovery context and replay identity

- [ ] 1.1 Build anonymized fixtures from [the incident](brainstorm.md) with reversed links, five missing inputs, prior results and a returning marked card. Reproduce the current failure without a live board.
- [ ] 1.2 Implement optional, validated occurrence, claim, observation and receipt data under [board-persistence](specs/board-persistence/spec.md); prove old documents round-trip without manufactured state.
- [ ] 1.3 Preserve recovery identities and delivered notifications through reload, deletion and journal renumbering; reject conflicting references without replacing the catalog.

## 2. Compute placement from the current graph

- [ ] 2.1 Apply [card-dependencies](specs/card-dependencies/spec.md) to manual moves, starts, claim checks, review transitions, unblock and reopening. Keep independent leaves runnable.
- [ ] 2.2 Reevaluate affected consumers on child closure or link changes without relying on provenance. Test shared producers, nested leaves, unmarked parents and unrelated backlog.
- [ ] 2.3 Stage existing-edge removals, additions and new children against the final graph per [design decision 2](design.md). Reject invalid edits without intermediate moves or lost history.

## 3. Apply one authorized Triage decision

- [ ] 3.1 Scope Triage writes to their active session and target in plugin and service; preserve guest and worker authorization under [agent-board-tools](specs/agent-board-tools/spec.md).
- [ ] 3.2 Extend [triage-orchestration](specs/triage-orchestration/spec.md) with explicit finalization, graph-only repairs and mixed existing/new work. Reject structural copies and invalid producer contracts; preserve preliminary clarification and ordinary split replay.
- [ ] 3.3 Commit the validated decision, events and replay receipt once under [board-service](specs/board-service/spec.md). Cover stale reads, conflicting retries, lost acknowledgements and concurrent edits.
- [ ] 3.4 Admit fresh requests for marked cards after Ready work under [board-dispatcher](specs/board-dispatcher/spec.md). Settle terminal decisions, stop only the previous session after commit and ignore stale events.

## 4. Stop unchanged recovery loops

- [ ] 4.1 Separate acknowledgement, explicit recovery and unresolved terminal blocks under [block-unblock](specs/block-unblock/spec.md). Preserve the original cause, decisions and attempt results.
- [ ] 4.2 Deduplicate origin delivery by occurrence across restart, paired events and Triage restatements while delivering genuine later failures with identical text.
- [ ] 4.3 Exercise the five-input graph repair and unchanged-obstacle paths through the service; prove no duplicate tasks, premature starts or repeat recovery turns.

## 5. Expose the recovery tools and prompts

- [ ] 5.1 Expose targeted context and repair parameters via the existing plugin tools. Return operation-specific write receipts while retaining full guest reads and errors.
- [ ] 5.2 Implement [the Triage prompt](triage-prompt.md) and align manual guest guidance without changing its transport. Test paraphrases, distinct results and refusal to split on external failures.
- [ ] 5.3 Update the orchestrator protocol and [session-start](specs/session-start/spec.md) worker instructions to use live producers, verified results and the corrected assignment on the original card.

## 6. Coordinate explicitly shared resources

- [ ] 6.1 Add validated board-local ownership storage and restart reconciliation for [resource-locks](specs/resource-locks/spec.md).
- [ ] 6.2 Add the authenticated worker-only acquisition endpoint and plugin tool. Validate ancestry, serialize grants, share within the owning tree, and yield contending attempts to To Do without a worker slot.
- [ ] 6.3 Release a group's locks when no group card remains active after Done, archive, or deletion. Reevaluate waiters with graph and dispatch checks, report cycles and prevent edits from orphaning active ownership.
- [ ] 6.4 Surface waiting key and holder in both board surfaces and diagnostics; teach workers to stop on contention. Test independent activity, restart and late events.

## 7. Route workers to the root working copy

- [ ] 7.1 Confirm the provisioning authority and multi-root policy before wiring [root-worktree](specs/root-worktree/spec.md). Persist verified bindings and validate all root paths across restart and graph edits.
- [ ] 7.2 Route manual and automatic launches through the confirmed directory. Reject missing, mismatched or stale bindings, stop orphan sessions and preserve project and model pins.

## 8. Distinguish failed execution from missing input

- [ ] 8.1 Classify explicit quota and infrastructure failures across host starts, Triage and workers under [session-turn-review](specs/session-turn-review/spec.md). Preserve ordinary counters, nudges and genuine question/permission handling.
- [ ] 8.2 Confirm the trusted run and recovery evidence sources before connecting [background-run-tracking](specs/background-run-tracking/spec.md). Persist operation identity and test missing, duplicate, conflicting and late evidence.
- [ ] 8.3 Expose machine causes and unknown outcomes without inferring success, dispatching replacement work or bypassing review.

## 9. Verify the complete recovery path

- [ ] 9.1 Run plugin-to-service regressions for the incident, a truly missing producer, unresolved evidence, competing trees, restart, run correlation and compact writes on a large board.
- [ ] 9.2 Verify the panel and page on isolated data. Run the full quality gate, rebuild all shipped bundles and verify the manifest and packaged tool registration.
- [ ] 9.3 Validate the change and record test evidence, outstanding integration decisions and the snapshot/rollback procedure from [the migration plan](design.md) before deployment. Do not mutate live data.
