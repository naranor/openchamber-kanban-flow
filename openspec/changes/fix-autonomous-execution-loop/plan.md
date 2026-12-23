# Autonomous Execution Recovery Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement this plan task-by-task. Use superpowers:executing-plans only where subagents are unavailable. Track steps here and completed outcomes in [tasks.md](tasks.md).

**Goal:** Make the original assignment executable after a failed attempt without multiplying cards, losing results or rerunning work on unchanged evidence.

**Architecture:** The agent identifies a useful correction; pure domain functions validate the final graph and compute placements. The existing catalog queue commits decisions, receipts and events together. The dispatcher, guest and plugin consume that state; host operations stay outside the queue.

**Tech Stack:** Strict TypeScript, Bun, `bun:test`, OpenChamber SDK, Biome, OpenSpec SuperSpec.

## Global constraints

- Follow [the proposal](proposal.md), [design](design.md), [incident](brainstorm.md) and linked deltas. Paths below are repository-relative. Functions and types not yet exported are proposed implementation seams, not installed SDK features.
- Start Apply only on the intended feature branch with the required approvals and isolated development worktree. Do not touch the user's live catalog, running sessions or environment. Use fixtures, fake storage and host doubles. The development worktree is separate from the runtime binding in Task 7.
- For each numbered item, add the failing assertion first, run the indicated test, verify the failure is behavioral, implement the smallest fix, rerun and refactor while green. Check off the matching item only after its tests pass. Each commit point is conditional on explicit user authorization; never stage dotpaths or unrelated changes.
- Do not add a waiting column, second dependency graph, retry settings, implicit directory, lock expiry or task-type rules. Keep ordinary failure handling, existing configuration and SDK bounds. Source contracts that require decisions are identified in Tasks 6–8. Record those decisions before wiring the corresponding adapters; do not guess or mark an unverified integration complete.

---

## Task 1: Preserve recovery context and replay identity

**Contract:** [board-persistence](specs/board-persistence/spec.md), design decisions 1 and 3.

**Files:** Create `tests/support/recovery.ts` and `src/domain/recovery.ts`. Modify `tests/boardPersistenceStore.test.ts`, `tests/triageDecomposeJoin.test.ts`, `src/domain/board.ts`, `src/domain/catalog.ts`, `src/domain/index.ts`, `src/domain/deleteCard.ts`, `src/domain/eventSeq.ts` and `src/store/boardRepository.ts`.

- [ ] **1.1 Red:** Build the reversed graph below using `boardOf`, `seedCard` and `NOW_ISO` from `tests/support/host.ts`. Add variants with a closed, verified child, a previously recorded split, a failed attempt and an orchestrator comment. Keep the five-input example in fixtures only.

```ts
export function reversedReport() {
  const producers = ['p1', 'p2', 'p3', 'p4', 'p5'];
  return boardOf(
    seedCard('report', 'triage', 'Assemble report', undefined, 'project', producers),
    ...producers.map(id => seedCard(id, 'todo', id, undefined, 'project')),
  );
}
```

- [ ] **1.1 Reproduce:** In the existing Triage suite show that a fresh request on the marked variant is excluded today and the current prompt requires a split. Keep the corrected assertions for Tasks 3 and 5 in their respective red steps. Verify the fixture itself has exactly the original IDs and reversed links.
- [ ] **1.2 Red:** Test old catalog round trips and a new round trip with receipt, occurrence, claim disposition and prior evidence. Assert absence of optional fields on the old document, not empty synthesized objects. Run `bun test tests/boardPersistenceStore.test.ts`; the new state must initially fail to round-trip.
- [ ] **1.2 Green:** Add optional typed data to the owning card and catalog entry. Keep the observed affected cards and incident edges in the repair request. Persist the accepted input and receipt with the original caller and generated IDs. Use the service's identity source, not event position or title.

```ts
export type RepairIdentity = Readonly<{
  boardSlug: string;
  cardId: string;
  claimId: string;
  operationId: string;
}>;
export type ExistingEdge = Readonly<{ childId: string; parentId: string }>;
```

- [ ] **1.3 Red:** Delete an unrelated card, renumber the log and reload. Assert the occurrence and receipt still resolve to the same operation and delivered sequences point to the retained events. Reject duplicate identities and dangling active references without overwriting storage.
- [ ] **1.3 Green:** Validate references after all cards are decoded and before catalog writes. Remap only sequence-based delivery bookkeeping during pruning. Preserve historical receipts independently of live links. Extend these validation paths for locks, bindings and runs in Tasks 6–8.
- [ ] **Check and commit point:** `bun test tests/boardPersistenceStore.test.ts tests/triageDecomposeJoin.test.ts` passes. Review the scoped diff for `feat(store): preserve recovery evidence and replay identities`.

## Task 2: Compute placement from the current graph

**Contract:** [card-dependencies](specs/card-dependencies/spec.md), design decision 2.

**Files:** Modify `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/agentGraph.ts`, `src/domain/deleteCard.ts`, `src/service/triageWire.ts`, `tests/cardDependenciesDomain.test.ts`, `tests/cardDependenciesCommand.test.ts`, `tests/triageDecomposeJoin.test.ts`. Create `src/domain/triageRepair.ts` and `tests/triageRepair.test.ts`.

- [ ] **2.1 Red:** Test an open parent with a Ready leaf and a Ready consumer whose child reopens. Assert worker start, claim, review and completion ignore parent state; manual Ready moves, unblock and review rejection cannot expose a consumer with an unfinished child.
- [ ] **2.1 Green:** Reuse the direct-child check in `validateCardReadyToStart`, `listDispatchClaimCandidates` and placement paths. Use unfiltered tasks. Apply the rule to changed consumers only, not every To Do card. Keep scheduling and project resolution separate from graph closure.
- [ ] **2.2 Red:** Add this case to `tests/triageDecomposeJoin.test.ts` using its `board`, `card` and `NOW` helpers. Repeat with Archived closure, an open sibling, multiple parents, stale markers and an unrelated backlog card.

```ts
test('a manually linked producer wakes its consumer', () => {
  const before = board([
    card('report', 'todo'),
    card('data', 'running', { parentIds: ['report'] }),
    card('unrelated', 'todo'),
  ]);
  const after = completeCard(before, { id: 'data', summary: 'verified', nowIso: NOW });
  expect(after.tasks.find(c => c.id === 'report')?.columnId).toBe('ready');
  expect(after.tasks.find(c => c.id === 'unrelated')?.columnId).toBe('todo');
});
```

- [ ] **2.2 Green:** Replace the marker filter in `joinDecomposedParents` and `cascadeDecomposeJoin` with the same affected-parent calculation. Diff before/after placement once for events. Keep nested leaves Ready and intermediate consumers in To Do. Preserve markers as provenance.
- [ ] **2.3 Red:** In `tests/triageRepair.test.ts` reverse the report edges in one request. Assert no new IDs, no temporary Ready move for the report, no loss of unrelated edges. Add negative tests for self-links, duplicate and conflicting edits, missing endpoints, cycles, incompatible origins and disruption of active work.
- [ ] **2.3 Green:** Build an immutable candidate from explicit removals, additions and resolved new-child indexes. Check affected scope and final DAG before evaluating placement. Reuse existing graph validation where applicable. Never expose intermediate calls to unlink or link. Preserve eligible producers even when the consumer is open.

```ts
const remove = producers.map(parentId => ({ childId: 'report', parentId }));
const add = producers.map(childId => ({ childId, parentId: 'report' }));
expect(childCardsOf(repaired, 'report').map(c => c.id).sort()).toEqual(producers);
expect(repaired.tasks.map(c => c.id).sort()).toEqual(before.tasks.map(c => c.id).sort());
```

- [ ] **Check and commit point:** `bun test tests/cardDependenciesDomain.test.ts tests/cardDependenciesCommand.test.ts tests/triageDecomposeJoin.test.ts tests/triageRepair.test.ts` passes. Review `fix(domain): place affected cards from the final producer graph`.

## Task 3: Apply one authorized Triage decision

**Contract:** [triage-orchestration](specs/triage-orchestration/spec.md), [board-service](specs/board-service/spec.md), [board-dispatcher](specs/board-dispatcher/spec.md), design decisions 1–3.

**Files:** Modify `src/domain/sessionRole.ts`, `src/domain/board.ts`, `src/domain/events.ts`, `src/plugin/roleGate.ts`, `src/service/agentIntake.ts`, `src/service/app.ts`, `src/service/triageWire.ts`, `src/service/dispatcher.ts`, `src/service/sessionEvents.ts`, `tests/orchestratorRole.test.ts`, `tests/triageDecomposeJoin.test.ts`, `tests/serviceDispatcher.test.ts`. Create `tests/triageRepairService.test.ts`.

- [ ] **3.1 Red:** Assert a single attached Triage session is not an orchestrator. Cover mixed worker/Triage ambiguity, wrong board, wrong target, closed claim, a role change between lookup and write, guest composites and denied unrelated writes.
- [ ] **3.1 Green:** Extend `SessionRole` and `classifySessionRole` across active boards. Restrict Triage to the claimed target and validated related edges. Pass the caller through the plugin and repeat authorization under the catalog queue. Preserve the separate guest path. A missing current claim never authorizes a fresh repair.
- [ ] **3.2 Red:** Exercise preliminary clarification, explicit zero-child finalization, reversal on a marked card, reuse plus one genuinely missing producer and replay of a legacy marked split. Reject repeated inputs/output under a new title and missing evidence on returning work.
- [ ] **3.2 Green:** Add a `kind: 'repair'` branch before the ordinary marker shortcut. Map `finalize: true` to a terminal correction. Validate inputs, deliverable, verification and consumer for new work. Distinguish fresh atomic work from unresolved recovery. Keep `kind: 'specify'` nonterminal and preserve `triage_children_already_created` for ordinary replay.
- [ ] **3.3 Red:** Use a deferred write and a concurrent link edit. A stale proposal must leave storage, event count, host stops and wakes untouched. An unrelated edit must survive. Simulate a lost response, reboot and resend the identical operation; change one field for the conflicting retry.
- [ ] **3.3 Green:** Authenticate and compare the original caller and exact accepted input for a stored identity before requiring an active claim for a new mutation. Compare affected snapshots including inbound edges. Allocate new IDs once; stage a validated command chain with contiguous events and a receipt. Save once, then emit and wake once. Return the receipt without any effects on replay.

```ts
expect(replayed).toEqual(firstReceipt);
expect(writesAfterReplay).toBe(writesAfterCommit);
expect(eventsAfterReplay).toEqual(eventsAfterCommit);
expect(stoppedSessions).toEqual([originalSessionId]);
```

- [ ] **3.4 Red:** Reenter a marked card explicitly. Test pending, attached and settled exclusions; missing project, disabled dispatch, Ready priority and capacity; no-decision termination; late host events after replacement. Run `bun test tests/triageDecomposeJoin.test.ts tests/serviceDispatcher.test.ts`.
- [ ] **3.4 Green:** Use claim disposition instead of marker presence in `listTriageClaimCandidates`. Set pending during prepare, attach only the same claim and never open a worker run for Triage. Clear terminal claims after a decision, return the result and best-effort stop only the detached session outside the queue. Keep ordinary start failures distinct from a settled empty reply.
- [ ] **Check and commit point:** `bun test tests/orchestratorRole.test.ts tests/triageRepairService.test.ts tests/triageDecomposeJoin.test.ts tests/serviceDispatcher.test.ts` passes. Review `feat(service): commit scoped triage repairs exactly once`.

## Task 4: Stop unchanged recovery loops

**Contract:** [block-unblock](specs/block-unblock/spec.md), [board-service](specs/board-service/spec.md), design decision 3.

**Files:** Modify `src/domain/board.ts`, `src/domain/events.ts`, `src/service/originDelivery.ts`, `src/service/sessionEvents.ts`, `src/service/app.ts`, `tests/blockUnblockDomain.test.ts`, `tests/originDelivery.test.ts`, `tests/triageRepairService.test.ts`.

- [ ] **4.1 Red:** Apply a block, an acknowledgement comment and a deliberate return to Triage. Confirm only the explicit action changes placement. A terminal restatement keeps the original occurrence and adds evidence without automatic Ready or Triage reentry.
- [ ] **4.1 Green:** Preserve the original cause and attempts across recovery. Keep typed block validation, counter, run closure, review cleanup and event ordering. Distinguish a new worker attempt from an unchanged Triage finding using recorded identity, not reason equality.
- [ ] **4.2 Red:** Deliver the original block, restate it, restart and rescan. Assert one origin send. Start a real new attempt with identical reason text; assert a separate delivery. Cover child notification, paired Done events, exhausted park, send failure and SDK text bounds.
- [ ] **4.2 Green:** Persist the delivery claim before sending. Suppress only an already represented occurrence; preserve sequence bookkeeping and the actual reason in history. Do not turn comments into a trigger.
- [ ] **4.3 Red/green:** Drive the fixture through `createServiceApp` with fake sessions. After repair assert only producers start; close them and assert exactly one eligible original consumer. For unchanged evidence, run further wakes and a catalog reload. Compare ID sets, starts and sends against the settled snapshot.

```ts
expect(listDispatchClaimCandidates(unresolved, NOW_ISO).map(c => c.id)).not.toContain('report');
expect(listTriageClaimCandidates(unresolved).map(c => c.id)).not.toContain('report');
expect(unresolved.tasks.find(c => c.id === 'report')?.columnId).toBe('blocked');
```

- [ ] **Check and commit point:** `bun test tests/blockUnblockDomain.test.ts tests/originDelivery.test.ts tests/triageRepairService.test.ts` passes. Review `fix(service): settle unchanged obstacles without another origin turn`.

## Task 5: Expose the recovery tools and prompts

**Contract:** [agent-board-tools](specs/agent-board-tools/spec.md), [session-start](specs/session-start/spec.md), [Triage prompt](triage-prompt.md), design decisions 1 and 7.

**Files:** Modify `src/plugin/index.ts`, `src/plugin/intakeTools.ts`, `src/domain/board.ts`, `src/domain/triageGuest.ts`, `src/ui/boardReady.ts`, `tests/plugin.test.ts`, `tests/triageGuest.test.ts`, `tests/triagePromptsGuest.test.ts`, `tests/sessionStartDomain.test.ts`, `tests/triageDecomposeJoin.test.ts`.

- [ ] **5.1 Red:** Capture plugin requests and tool content. Test `kanban_show` provides the relevant history, links, evidence and observations. Check preliminary vs terminal clarification, mixed existing/new work, invalid XOR before HTTP and identical write results on boards differing only in unrelated history.
- [ ] **5.1 Green:** Extend tool schemas and descriptions. Project writes to the actual affected identities, resulting placement, generated ID mapping, relevant changes and diagnostics. Keep notices and errors distinguishable. Preserve full guest documents and authenticated discovery. Test the explicit set of allowed commands rather than a historical count.
- [ ] **5.2 Red:** Test that the service prompt asks for history and cross-tree producer search, preserves deliverable type, supports no children and forbids a renamed copy. Contrast a missing input check with a producer that can actually generate the input. Test guest JSON parsing separately.

```ts
const prompt = buildTriageAgentPrompt(seedCard('report', 'triage'), 'sample');
for (const term of ['kanban_show', 'kanban_list', 'kanban_clarify', 'finalize', 'kanban_block']) {
  expect(prompt).toContain(term);
}
```

- [ ] **5.2 Green:** Implement the reviewed prompt as bundled instructions with board and card data clearly delimited. Keep the guest JSON protocol and its direct/nested index rules; support an atomic outcome without a dummy child. Test prompt guidance for paraphrases separately from deterministic rejection of structural copies. Do not invoke a model from service tests.
- [ ] **5.3 Red/green:** Replace obsolete orchestration instructions with acknowledgement by comment and deliberate recovery. Use `childCardsOf` for current worker results and keep `Assembler` only for marked consumers with live children. Test removed links, prior evidence, the first `kanban_show`, heartbeat, worker restrictions, project and runtime pins. Add lock usage only with the tool in Task 6.
- [ ] **Check and commit point:** `bun test tests/plugin.test.ts tests/triageGuest.test.ts tests/triagePromptsGuest.test.ts tests/sessionStartDomain.test.ts tests/triageDecomposeJoin.test.ts` passes. Review `feat(plugin): expose recovery evidence and compact decision receipts`.

## Task 6: Coordinate explicitly shared resources

**Contract:** [resource-locks](specs/resource-locks/spec.md), [board-dispatcher](specs/board-dispatcher/spec.md), design decision 4.

**Files:** Create `src/domain/resourceLocks.ts` and `tests/resourceLocks.test.ts`. Modify `src/domain/board.ts`, `src/domain/catalog.ts`, `src/domain/events.ts`, `src/domain/deleteCard.ts`, `src/domain/dispatchIdle.ts`, `src/store/boardRepository.ts`, `src/service/app.ts`, `src/service/dispatcher.ts`, `src/plugin/index.ts`, `src/plugin/roleGate.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, `tests/plugin.test.ts`, `tests/dispatchReadinessUi.test.ts`, `tests/serviceDispatcher.test.ts`.

- [ ] **6.1 Scope:** Keys contend only within one board. A group is the owner and its descendants. Release when no group card remains present outside Done and Archived, including after the last member is archived or deleted. Keep a lock while any group card is still active.
- [ ] **6.1 Red/green:** Add grant, contention and reboot round trips. Validate active ownership and wait references before dispatch. Reject orphaning edits and report cycles. Do not expire a lock.
- [ ] **6.2 Red:** Race two unrelated workers for the same key using `Promise.all`. Verify one grant and one durable wait. Repeat for independent keys, same-tree siblings, invalid ancestors and ambiguous callers. Assert a detached worker cannot start protected work.

```ts
type LockRequest = Readonly<{
  boardSlug: string;
  callerSessionId: string;
  resource: string;
  parentCardId: string;
}>;
type LockResult =
  | { status: 'granted'; ownerCardId: string }
  | { status: 'waiting'; ownerCardId: string };
```

- [ ] **6.2 Green:** Register `kanban_acquire_lock` with `POST /v1/locks/acquire`, not generic apply. Derive the active worker from the caller and verify same-board ancestry. Serialize grant/reuse/wait decisions. On wait persist the requested owner and key, close the attempt once, detach, move to To Do and release capacity without charging a failure. Return an explicit wait and stop the former session outside the queue.
- [ ] **6.3 Red:** A1 acquires for A in To Do. A1 finishes, B1 contends, the service restarts and A2 uses A's resource. Assert B1 still waits. Complete A while A2 is still active and assert the lock remains. Close the last active group card, including archive and delete variants, and assert B1 may proceed only if its producers are closed and its grant is confirmed. Rejected completion leaves ownership unchanged.
- [ ] **6.3 Green:** After Done, archive, or deletion, recompute whether the group still has an active card. Release in the same transaction only when none remain, then reevaluate affected waiters under existing order. Recheck both gates on producer closure, manual start, dispatcher prepare and attachment. Never wake blocked cards or grant on a non-final group close, re-completion, timeout or restart.
- [ ] **6.4 Red/green:** Show the waiting key and holder in `explainDispatchIdle`, `kanban_diagnostics` and both surfaces. Include worker instructions to request only explicit conflicts and stop on wait. Verify late host events cannot clear a wait and unrelated shared-environment work still runs.
- [ ] **Check and commit point:** `bun test tests/resourceLocks.test.ts tests/plugin.test.ts tests/serviceDispatcher.test.ts tests/dispatchReadinessUi.test.ts` passes. Review `feat(dispatch): hold explicit resources through parent completion`.

## Task 7: Route workers to the root working copy

**Contract:** [root-worktree](specs/root-worktree/spec.md), [session-start](specs/session-start/spec.md), design decision 5.

**Files:** Create `src/domain/rootWorktree.ts` and `tests/rootWorktree.test.ts`. Modify `src/domain/board.ts`, `src/domain/triageRepair.ts`, `src/store/boardRepository.ts`, `src/service/hostSessions.ts`, `src/service/dispatcher.ts`, `src/service/app.ts`, `src/host/sessions.ts`, `src/ui/boardReady.ts`, `tests/sessionStartHost.test.ts`, `tests/runtimePinService.test.ts`, `tests/sessionStartPanel.test.ts`.

- [ ] **7.1 Decision:** Identify who supplies a verified worktree and how required bindings and incompatible roots are determined. Confirm the host contract on a controlled project. Do not manufacture directories, add host permissions or infer that every task needs Git.
- [ ] **7.1 Red/green:** Traverse every parent path and deduplicate roots by identity. Test a diamond, distinct roots, conflicting bindings, an active reparent, a stale checkout after restart and non-repository work. Persist only confirmed bindings. Report unresolved ambiguity before launch.
- [ ] **7.2 Red:** Capture manual and automatic start inputs. Check that both request the same verified root directory, frozen project and model, and that a mismatched or null returned directory leaves no attached worker. Change the binding during a deferred launch and assert the orphan stops.
- [ ] **7.2 Green:** Extend `ServiceSessionStartInput` with an optional confirmed directory and forward it through `createHostSessionStarter`. Use the service route for required bindings when the guest cannot verify the directory. Recheck the prepared binding and host response before attaching. Treat mismatch as a visible start failure, not a reason to retry elsewhere.

```ts
const directoryFields = input.directory === undefined ? {} : { directory: input.directory };
const matches = input.directory === undefined || started.directory === input.directory;
```

- [ ] **Check and commit point:** `bun test tests/rootWorktree.test.ts tests/sessionStartHost.test.ts tests/runtimePinService.test.ts tests/sessionStartPanel.test.ts` passes. Record controlled host evidence separately from unit doubles. Review `feat(session): verify root worktree routing before attachment`.

## Task 8: Distinguish failed execution from missing input

**Contract:** [session-turn-review](specs/session-turn-review/spec.md), [background-run-tracking](specs/background-run-tracking/spec.md), design decision 6.

**Files:** Create `src/domain/backgroundRun.ts` and `tests/backgroundRun.test.ts`. Modify `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/dispatchIdle.ts`, `src/store/boardRepository.ts`, `src/service/hostSessions.ts`, `src/service/dispatcher.ts`, `src/service/sessionEvents.ts`, `src/service/app.ts`, `src/ui/surfaceRenderer.ts`, `tests/serviceSessionEvents.test.ts`, `tests/dispatcherLiveness.test.ts`, `tests/dispatchReadinessUi.test.ts`.

- [ ] **8.1 Red:** Inject explicit quota exhaustion and transport unavailability during start and during Triage and Running turns. Assert `capability`, the real diagnostic, no fabricated question, no repeat nudge and no split. Contrast a real permission request, ordinary errors, an unclassified HTTP failure and a missing error message.
- [ ] **8.1 Green:** Preserve host error details and classify confirmed unavailability before ordinary nudges or requeue. Match session and attempt before settlement. Keep ordinary counter semantics with and without configured limits, existing orphan handling, and the awaiting-input session path.
- [ ] **8.2 Decision:** Confirm the trusted source of run IDs and terminal evidence, and what can verify infrastructure recovery. Specify the adapter against that source before connecting it. Treat absent evidence as unconfirmed, never as a successful run or a reason to retry.
- [ ] **8.2 Red:** Interleave results for unrelated operations, a reused process ID, conflicting terminal events, a duplicate after restart and an old attempt completing after replacement. Match every part of the association, not the process list or log tail.

```ts
type RunRef = Readonly<{ boardSlug: string; cardId: string; attemptId: string; runId: string }>;
function sameRun(a: RunRef, b: RunRef): boolean {
  return a.boardSlug === b.boardSlug && a.cardId === b.cardId &&
    a.attemptId === b.attemptId && a.runId === b.runId;
}
```

- [ ] **8.2 Green:** Persist the association at registration. Verify provenance before matching the reference, attach accepted evidence to its originating attempt only, return without effects for an identical replay and expose conflicting evidence. Do not advance a replacement attempt.
- [ ] **8.3 Red/green:** Surface cause and missing evidence on the card and in diagnostics. Test no automatic completion, review bypass, replacement run or inference from another process, even when the agent session ends.
- [ ] **Check and commit point:** `bun test tests/backgroundRun.test.ts tests/serviceSessionEvents.test.ts tests/dispatcherLiveness.test.ts tests/dispatchReadinessUi.test.ts` passes. Review `fix(session): correlate run evidence and preserve machine failure causes`.

## Task 9: Verify the complete recovery path

**Contract:** All deltas in [specs](specs/), [migration plan](design.md).

**Files:** Modify `tests/autonomyE2e.test.ts` and `tests/plugin.test.ts`. Use `tests/support/host.ts` and `tests/support/recovery.ts`. Regenerate `panel/main.js`, `panel/page.js`, `service/main.js` and `plugin/index.js` through `scripts/build.ts` only.

- [ ] **9.1 Red:** Run the packaged plugin against the isolated service and a scripted agent using real tool payloads. Drive blocked report → explicit Triage → link-only repair → producers → original consumer → Done. Compare IDs, results, ordered events, session starts and notifications at each step. No extra consumer or polling card may appear.
- [ ] **9.1 Green:** Repeat with one genuinely absent producer, unchanged evidence, a lost response, simultaneous owners, restart, stale run evidence and unrelated history. Assert precisely one new producer only in the missing-producer case. Verify identical compact write results and unchanged full guest reads. Fix failures at their owning layer.
- [ ] **9.2 Check:** Run `bun run build` before packaged tests. Run `bun test tests/autonomyE2e.test.ts tests/plugin.test.ts`. Inspect both surfaces on isolated fixtures for waiting, release, machine failure and human input. Compare plugin registration, board discovery and role permissions with the shipped bundle.
- [ ] **9.2 Full gate:** Run `bun run check`. Require formatting, lint, typecheck, all Bun tests, build and manifest verification to succeed. Inspect generated diffs and run `git diff --check`. Do not suppress diagnostics or treat a mocked host as proof of a live integration.
- [ ] **9.3 Handoff:** Run `openspec validate fix-autonomous-execution-loop --strict`. Record the commands, outcomes, actual integration evidence and unresolved decisions in the Apply handoff. Do not report Apply complete while a required decision or check is missing. Leave formal verification to `/opsx:verify`.
- [ ] **9.3 Rollback rehearsal:** On a disposable catalog, pause dispatch, snapshot, reload and compare ownership, receipts, bindings and outstanding operations. Document how to reconcile later writes before restoring compatible data and bundles together. A real deployment requires its own restorable snapshot and authorization.
- [ ] **Commit point:** Review `test(autonomy): verify recovery end to end and rebuild shipped bundles`. No live board update, deployment, merge, push or archive is part of this plan.
