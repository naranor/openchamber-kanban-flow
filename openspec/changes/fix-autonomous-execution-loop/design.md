## Context

The failure crosses three boundaries. `unblockCard` can return a card to Triage without changing its inputs. `buildTriageAgentPrompt` mandates a split without consulting the failed attempt. `expandDecomposeTriageCard` creates new children and promotes leaves, even when the useful change would be to reverse a link to an existing producer. The dispatcher then runs the new leaf against the same missing inputs.

The board already has a graph, a serialized catalog writer, an event journal, and a dispatcher. Keep those as the authority for state transitions. The agent interprets the brief and the evidence; the service validates references, graph consistency, ownership, and the result of each write. Neither a prompt nor a comparison of task titles can do both jobs.

## Goals / Non-Goals

**Goals**

- Recover on the original card. Permit corrections with no new children, including when the card already has children.
- Make the final graph determine execution order. Keep independent work parallel and coordinate explicit resource conflicts across child attempts.
- Preserve the root working copy, distinguish actual run outcomes from assumptions, and keep agent write responses independent of unrelated board history.

**Non-goals**

- No new workflow column, `dependsOn` graph, replanning commands, task-specific concurrency rules, or resource registry.
- No inferred credentials, environments, worktree paths, retry budgets, lock expiry, or periodic LLM checks.
- No automatic rewrite of historical trees or rerun of the incident on a live board.

## Decisions

### 1. Recover through the existing Triage tools

Use the [Triage prompt](triage-prompt.md) for service claims. Supply board and card identity and expose the current brief, block reason, prior attempts, comments, decisions, and graph through `kanban_show`. Use `kanban_list` to find candidates outside the current subtree, then read only relevant cards. Do not embed the whole board in the prompt. Keep the manual guest JSON protocol separate but consistent about optional splitting, deliverable type, and edge direction.

Keep `kanban_comment` non-mutating with respect to placement. An orchestrator acknowledging an unresolved block comments without unblocking. Preserve Blocked → Triage for recovery. A card's previous decomposition is evidence, not a reason to exclude it from a new, explicitly requested Triage pass. Continue to exclude pending and attached claims.

Extend existing tool contracts rather than issuing a sequence of independent moves:

- `kanban_clarify` can finalize a corrected brief with no children, or submit a repair of existing links by card ID. Make finalization explicit so a preliminary clarification does not accidentally start work before a planned split.
- `kanban_decompose` submits genuinely new children, their existing index-based links, and any required edits to existing links together. Retain the original card as the consumer when it already owns the deliverable. Never replace its old subtree wholesale.
- `kanban_block` records an unresolved obstacle, evidence already checked, and what would make progress possible. Finish the Triage claim without reissuing the same recovery request. A new notification is not proof that inputs changed.

Validate the active Triage session, board, and target at the service boundary. `classifySessionRole` currently recognizes workers only on Running cards; do not rely on the absence of a worker match to authorize Triage edits. Restrict a Triage repair to the claimed card and relevant links, without granting general write access to other cards. Preserve manual guest authorization separately. End the claim on any terminal outcome, not on preliminary clarification. Return the result before stopping the attached session; late session events must not affect a later attempt.

### 2. Commit the final graph, not individual intermediate moves

In `src/service/app.ts`, validate and apply the proposal inside the existing catalog queue. Check the expected card and affected links against the latest state. Reject stale edits, missing endpoints, unauthorized cross-board or cross-origin links, self-links, duplicate edges, cycles, and edits that invalidate active work. A stale proposal must be reread, not silently reapplied.

Build the candidate graph in memory. Remove only the specified obsolete edges, add the proposed edges and children, then validate and compute placement from the final graph. Persist state and ordered events together before notifying subscribers or scheduling a claim. Do not implement reversal as separate public `kanban_unlink` and `kanban_link` calls: the first call could release a consumer prematurely.

For example, if producer P currently waits for report R, P is incorrectly listed as a parent of R. Remove P from R's `parentIds` and add R to P's `parentIds` in the same change. R stays in To Do. P can become Ready if its own prerequisites are satisfied. Neither card is recreated.

Use direct `parentIds` relationships for readiness and current child results. Keep any decomposition provenance separate from the live graph; do not let stale `triageDecomposedChildIds` drive claims, assembler instructions, or promotion. Reevaluate affected consumers after a repair, link change, or child closure. A parent cannot be Ready with any direct child outside Done or Archived. A child's start, claim, review, and completion ignore parent status.

Reevaluate only cards whose wait or readiness changed, not every unrelated To Do item. A card waiting on both a producer and a resource stays in To Do until both conditions clear. Apply the same checks to manual starts and dispatcher claims. Preserve existing project, schedule, review, and capacity checks.

### 3. Separate duplicate delivery from semantic duplication

Correlate recovery with the original block occurrence and the Triage claim. Persist a stable operation identity and its committed result alongside the existing idempotency data. A replay of an accepted operation returns its original IDs and outcome; a conflicting payload under the same identity fails. Do not use a title, a timestamp alone, or a journal position that may change after deletion as a durable identity.

Use `originDelivery.ts` to distinguish redelivery of a notification from a new obstacle. A Triage conclusion that the same obstacle remains is recorded in history without causing another automatic recovery turn for that occurrence. A new attempt, new producer result, or explicit correction is traceable separately. Keep genuine user questions and permission requests on the existing waiting-input path.

The agent must explain the missing result, why existing work cannot supply it, and how a new child can produce it without the missing input. The service can reject duplicate identifiers, repeated submissions, unchanged copies, and invalid graphs. It cannot infer semantic equivalence from arbitrary prose. A changed title alone is not evidence of progress. Test paraphrases against the prompt as well as testing structural invariants in code.

### 4. Bind locks to parents, not sessions

`kanban_acquire_lock` takes an explicit resource key and `parentCardId`. Resolve the requesting worker from its active session. Verify the named parent is an ancestor on the same board and validate ownership inside the catalog queue. The worker must acquire before performing the conflicting operation. Never infer a lock from task type, process count, or a shared worktree.

- If free, persist ownership for the named parent before returning success. The parent need not be Running.
- If the requesting card belongs to the owner's tree, allow use without transferring ownership. Retrying acquisition must not create another lock.
- On contention, persist the requested key and parent, close the worker attempt with a resource-wait reason, move it to To Do, and release its execution slot. The worker must not continue the protected operation. Show the key and owner in diagnostics and the card UI.
- A group is the owner and its descendants on the same board. Identical keys contend only within one board. Release the group's locks in the same catalog update when no group card remains active: still present and outside Done and Archived. This includes the last member entering Done, being archived, or being deleted. Reevaluate waiters using existing dispatch ordering and all readiness checks. Serialize competing grants and recheck ownership before use. Closing one member while another remains active, losing a session, or restarting the service does not release the lock.

Persist owners and waiters together with the board data. Reconcile them before dispatch after restart. Reject a graph edit that would silently move an active holder out of its owning tree. Report circular waits rather than trying to break them by expiring a lock.

### 5. Share a root worktree through the session adapter

Resolve all parent paths to their roots, deduplicating roots reached through multiple edges. Where a worktree is required, persist the confirmed project and working directory against the root. Descendants reuse that binding; independent roots must not accidentally share a checkout. Recheck the binding after graph changes. Do not silently select the first parent or substitute a project directory for a missing worktree.

The installed SDK's `ServiceSessionStart` accepts `directory`, and `ServiceSessionStarted` reports `directory` or `null`. The current `createHostSessionStarter` forwards only the project, prompt, title, and optional model. Pass the confirmed directory through the service start contract for both dispatcher and manual starts. Validate the target before launch and check the returned directory before accepting the session. Surface a mismatch as a start failure; do not retry in another directory. Passing a directory is not provisioning a worktree. Do not create paths or grant new host permissions implicitly.

### 6. Distinguish failed execution from missing human input

Preserve the cause at the host adapter, dispatcher, and `sessionEvents.ts` boundaries. Classify explicit quota and infrastructure failures separately from questions and permissions. Keep the original diagnostic available to the responsible card. Unknown failures remain visible failures, not fabricated user questions. No failure classification alone authorizes another split or a retry.

For background work, associate the operation's reported identity with the originating card and attempt. Only accept completion evidence for that operation. An unrelated process, an idle agent, or a missing final log line proves neither success nor failure. A late result belongs to its original attempt and must not complete newer work. When status cannot be established, report the missing evidence and keep the card from claiming success.

### 7. Keep agent write acknowledgements small

Project successful writes into operation-specific results at the plugin boundary. Include the affected card IDs, resulting state, graph changes or created ID mapping where applicable, and any warnings or refusal. Preserve errors as errors. The full service document remains available to UI callers; `kanban_show` and `kanban_list` provide agent reads. Test that adding unrelated history does not expand an acknowledgement for the same operation.

## Risks / Trade-offs

- **A graph repair races another worker** → Reject stale proposals atomically and return the affected references for a fresh read.
- **An agent paraphrases a duplicate** → Require a distinct deliverable and evidence of missing work; do not claim deterministic semantic detection.
- **A lock outlives a failed group** → Persist and expose ownership. Release only when the group has no remaining active card. Do not expire a lock or release it because one child failed.
- **Worktree routing is not supported as expected by the host** → Verify the SDK integration with a controlled project before enabling bound starts. A prompt mentioning a path is not isolation.
- **A caller depends on the old write response** → Update the plugin contract and its consumers together; retain the UI document contract.

## Migration Plan

1. Add anonymized regression fixtures for reversed links, unchanged blocks, existing children, lock contention, late run results, and large board histories. Exercise them with fake host sessions and in-memory storage.
2. Introduce validated, optional persistence fields. Existing documents without these fields remain readable; absence does not invent a lock, worktree, or active operation. Verify round trips and restart behavior before enabling writers.
3. Implement graph repair, terminal Triage outcomes, delivery deduplication, and dispatch checks before switching prompts. Test the five-file scenario through the plugin and service: no new cards, no early consumer claim, and continuation on the original card.
4. Verify resource ownership, worktree routing, failure classification, and compact acknowledgements. Run the full project checks and rebuild the shipped bundles together. Do not exercise migrations against the live board.
5. Before deployment, preserve a restorable catalog snapshot. For rollback, pause dispatch and reconcile live ownership and running operations first. Do not let an older writer discard newly persisted state. Restore compatible bundles and data together, accounting for changes since the snapshot.

## Open Questions

- Which authorized component provisions or supplies the root worktree? How should a card shared by independent roots with different worktrees be routed?
- Which trusted host or runner signal can confirm a detached operation's outcome or infrastructure recovery after the originating session has ended?
