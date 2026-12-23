## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST retain `contributes.opencodePlugin: "plugin"`, the SDK folder entry, and a self-contained `plugin/index.js` default-exporting `{ id: 'kanban-flow', setup }`. The registered tools MUST be `kanban_acquire_lock`, `kanban_approve_review`, `kanban_attach`, `kanban_attachment_read`, `kanban_block`, `kanban_clarify`, `kanban_comment`, `kanban_complete`, `kanban_create`, `kanban_create_graph`, `kanban_decompose`, `kanban_diagnostics`, `kanban_edit`, `kanban_goal_verdict`, `kanban_heartbeat`, `kanban_link`, `kanban_list`, `kanban_move`, `kanban_projects`, `kanban_reject_review`, `kanban_request_review`, `kanban_request_triage`, `kanban_resolve_blocked`, `kanban_show`, `kanban_unblock` and `kanban_unlink`. Preserve `{ content: string }`, required non-blank `boardSlug` except for list and projects, and no package imports, new permissions or service/plugin model calls.

Read `listen.json` from non-blank `OPENCHAMBER_SERVICE_DATA_DIR`, otherwise from `guest-data/kanban-flow` under `OPENCHAMBER_DATA_DIR` or the documented `<homedir>/.config/openchamber` root. Use its port and token for authenticated loopback calls without displaying them. Missing discovery MUST explain where the host file belongs and how to start the board. Invalid discovery, authorization or connectivity MUST report an error without inventing settings or modifying data.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the packaged plugin is loaded
- **THEN** all listed tools register, the lock tool requires a board and discovery failure cannot write to a board

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** the listener is absent, invalid or unreachable
- **THEN** error content is returned without a board mutation

#### Scenario: Guest-data listen is used without SERVICE_DATA_DIR

- **WHEN** no service directory override exists and the host-created listener is valid
- **THEN** the plugin uses its authenticated loopback endpoint

### Requirement: kanban_clarify tool

`kanban_clarify` MUST accept `boardSlug`, `cardId`, non-blank `title`, and string `description` which may be empty. Without explicit finalization it MUST post `specifyTriageCard` without `nowIso`, keep the card in Triage and retain the session. Explicit `finalize: true` MUST submit the terminal `decomposeTriageCard` repair variant with the corrected brief, recovery context and any existing-edge edits, without requiring children. Repairs MUST require the current claim and reject blank identities, stale data and edits outside the claim. Local schema errors MUST NOT issue writes.

#### Scenario: Clarification-only outcome

- **WHEN** a worker's erroneous input reference has been corrected with evidence and the Triage agent finalizes the brief
- **THEN** the original card exits Triage subject to its current gates and no child is created

#### Scenario: Clarify applies specifyTriageCard wire

- **WHEN** a valid preliminary clarification is submitted
- **THEN** the same session remains available to submit the final graph

#### Scenario: Blank title is rejected locally

- **WHEN** a clarification supplies only whitespace for the title
- **THEN** the plugin refuses it before HTTP

### Requirement: kanban_decompose tool

`kanban_decompose` MUST require a board and card and exactly one of a non-blank title with description or non-empty children. The former sends `kind: 'specify'`; ordinary creation sends `kind: 'decompose'`. Children carry `title`, optional `description` and optional `assigneeProjectId`. Preserve optional parent edits and the `childIndex` link format with exactly one of `parentCardId` or `parentChildIndex`. Omitted or empty links synthesize direct links to the target. Preserve `triage_children_already_created` for ordinary replay. Reject mixed or missing modes locally. No model calls.

For an explicit repair including genuinely new work, the plugin MUST submit the new children, links, existing-edge edits and recovery context together as `kind: 'repair'`. A returning agent MUST NOT resubmit an ordinary split to bypass validation. Reuse existing card IDs for existing work.

#### Scenario: Existing and new producers

- **WHEN** one missing input has a producer and another requires genuinely new work
- **THEN** the agent submits a single repair linking the existing producer and creating only the other one

#### Scenario: Decompose specify mode posts kind specify

- **WHEN** title and description alone are supplied
- **THEN** the wire uses `kind: 'specify'` and keeps the session

#### Scenario: Decompose graph mode posts kind decompose

- **WHEN** ordinary child creation omits links
- **THEN** `kind: 'decompose'` carries direct links to the target

#### Scenario: XOR violation rejects without HTTP

- **WHEN** the caller supplies both independent modes
- **THEN** validation returns an error before posting

#### Scenario: Idempotent notice surfaces in tool content

- **WHEN** the original split is repeated for a marked card
- **THEN** the plugin returns the service notice without reporting new children

### Requirement: Session role for plugin writes

The plugin MUST take the session from execute context `sessionID` or `sessionId` when the former is absent. Blank callers receive `Caller session is required` before HTTP. The authenticated role route and service MUST classify active board assignments consistently: a unique Running match identifies its worker, a unique attached Triage match identifies its scoped Triage session, multiple matches yield `Ambiguous worker session` without applying, and otherwise unassigned sessions retain the orchestrator role. A completed or stale claim MUST NOT authorize further repairs.

Apply and attachment writes MUST forward the non-blank `callerSessionId` and revalidate at commit. Ordinary guest operations without a caller retain their guest contract. Triage writes MUST be confined to clarification, decomposition, repair and block of the claimed card, with only relevant graph edits. Lock acquisition requires an active worker and the separate acquisition endpoint. Role lookup alone MUST NOT authorize a mutation.

#### Scenario: Running assignee is a worker

- **WHEN** one Running assignment matches the session
- **THEN** the worker is scoped to that board and card

#### Scenario: Session without a running card is an orchestrator

- **WHEN** an ordinary session has no worker or Triage assignment
- **THEN** the orchestrator role applies

#### Scenario: Two running cards are ambiguous

- **WHEN** two active cards match a caller
- **THEN** the plugin refuses the write with `Ambiguous worker session`

#### Scenario: Wrong target

- **WHEN** a Triage session attempts a repair on another board or another agent's card
- **THEN** the service refuses the write even if the plugin's earlier lookup succeeded

### Requirement: kanban_complete tool

`kanban_complete` MUST retain required board and card IDs, a non-blank summary and optional plain-object handoff. Return `Completion summary is required` or `Completion handoff must be an object` locally for invalid input. Submit `completeCard` with the verbatim summary and supplied handoff, including an empty object, without `nowIso`. Preserve completion and review gates. On success set Done and `completionSummary`, clear block memory, and follow run history rules: close an open attempt, patch a last completed attempt, or append a completed attempt. Emit `card.completed`, `card.run_ended` only for a close or append, then the move and applicable cascades. Locks are released only when the owning group has no remaining active card.

#### Scenario: Complete requires summary and moves to done with cascades

- **WHEN** completion with a valid summary closes the last producer
- **THEN** the primary completion and run events precede any eligible parent promotion

#### Scenario: Complete with optional handoff object

- **WHEN** a worker completes a child with a handoff
- **THEN** the result is recorded on that attempt, eligible consumers advance, and the parent's lock is retained

#### Scenario: Complete from blocked clears block memory

- **WHEN** a permitted completion succeeds on a blocked card
- **THEN** its active block fields are absent in Done

#### Scenario: Blank summary is rejected

- **WHEN** a summary is blank
- **THEN** the local error is `Completion summary is required`

#### Scenario: Non-object handoff is rejected locally

- **WHEN** a handoff is a string
- **THEN** the plugin reports `Completion handoff must be an object` without applying

#### Scenario: Re-complete replaces completionSummary

- **WHEN** a completed card receives a corrected summary without a handoff
- **THEN** the last completed attempt is patched without its previous handoff and no duplicate run end or release occurs

### Requirement: kanban_diagnostics reads dispatch idle reasons

`kanban_diagnostics` MUST require `boardSlug`, return `boardSlug is required` locally when blank, and read `/v1/boards/<slug>/dispatch-idle` without posting commands. Print reasons in order, prefixing card messages with `<cardId>: `. Retain `Dispatcher is off: maxConcurrentRunning is unset` and surface non-success errors. Report resource waits with key and owner, distinguish machine causes and never invent a project or cap.

#### Scenario: Unset cap returns the dispatcher-off line

- **WHEN** no dispatch capacity is configured
- **THEN** the tool reports that the dispatcher is off

#### Scenario: Blank slug does not fetch

- **WHEN** a slug contains only whitespace
- **THEN** the tool returns `boardSlug is required` before HTTP

#### Scenario: Card reason is prefixed with the card id

- **WHEN** a worker has yielded its slot waiting for a resource
- **THEN** the read identifies the waiter, key and holder without mutating the board

## REMOVED Requirements

### Requirement: Agent APPLY_TYPES count forty-one

**Reason**: A fixed historical API count conflicts with the existing service and does not verify which operations a role can perform.

**Migration**: Check the actual registered command set and per-role permissions, including create graph, edit, deletion and attachment paths. Keep lock acquisition separate from generic apply.

## ADDED Requirements

### Requirement: Create tools carry an explicit worktree request

`kanban_create` and `kanban_create_graph` descriptions MUST tell the orchestrator to decide whether the new card needs a separate worktree and, when it does, to pass that request as an explicit parameter. The tools MUST accept optional `worktree: true` on `kanban_create` and on each `kanban_create_graph` node. Omission MUST mean no separate worktree was requested. The plugin MUST forward the parameter and MUST NOT invent a directory.

#### Scenario: Orchestrator requests a separate worktree

- **WHEN** the orchestrator creates a card with `worktree: true`
- **THEN** the create call carries that request and a later start uses the confirmed directory returned for it

#### Scenario: Create without a worktree request

- **WHEN** the orchestrator omits `worktree`
- **THEN** the card is created without provisioning a separate working copy

### Requirement: Repair context and compact agent receipts

`kanban_show` MUST expose the observed state, links, block and attempt history, decisions and result references. Repairs MUST bind operation identity and affected snapshots to the claim and identify each edge by both IDs.

#### Scenario: Stale link

- **WHEN** the observed parent set differs at apply time
- **THEN** no part of the proposed change is committed

### Requirement: Operation-specific write results

Plugin writes MUST return outcome, affected IDs and placement, created ID mappings, relevant link changes and diagnostics as applicable. They MUST omit unrelated tasks and journal entries. Waiting and errors MUST be distinguishable from success. Guest document responses remain unchanged.

#### Scenario: Small write on a large board

- **WHEN** a heartbeat or comment is repeated on an equivalent fixture with extensive unrelated history
- **THEN** the result contains no unrelated history and its size is independent of that history

#### Scenario: Lock tool caller

- **WHEN** an active worker calls `kanban_acquire_lock` with a resource and verified ancestor
- **THEN** the plugin forwards the caller to the acquisition endpoint and distinguishes a grant from a wait or refusal
