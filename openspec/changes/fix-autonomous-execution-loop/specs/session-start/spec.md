## ADDED Requirements

### Requirement: Resume the original work with verified context

After repair, manual and automatic starts MUST supply the original ID, corrected brief, block and decision history, attempts, results and live child IDs. Workers MUST be told to read child results with `kanban_show` and resume verified work. Historical markers MUST NOT override live links. Preserve pins, project checks, review gates and the deliverable. Verify any required directory under `root-worktree` before accepting the start.

#### Scenario: Continue after producer completion

- **WHEN** the final producer closes and the corrected consumer starts
- **THEN** the worker sees the earlier failure, the correction and current producers' IDs on the same card, not a fresh duplicate assignment

#### Scenario: Manual start during contention

- **WHEN** a worker attempts to start manually while its resource wait is unresolved
- **THEN** no host session starts and the wait remains visible

### Requirement: Name the first-parent working copy in the worker prompt

When parents resolve to different worktrees, the worker prompt MUST name the first parent's directory as the working copy and list the other worktree paths.

#### Scenario: Prompt lists the other parent copies

- **WHEN** a started card's parents resolve to different confirmed worktrees
- **THEN** the prompt names the first parent's directory as the working copy and lists the other worktree paths

## MODIFIED Requirements

### Requirement: Orchestrator protocol constant and worker intake lines

The domain MUST export `ORCHESTRATOR_PROTOCOL` as the prefix of the `kanban_list` description, never installed via `instructions.set` or injected into worker prompts. It MUST define producer children, consumers waiting in To Do and independent siblings. An open parent MUST NOT delay a child. Distinguish resource contention, machine failure and human input. Never split to relieve contention. The protocol MUST tell the orchestrator to decide at card creation whether a separate worktree is needed and to pass that request as an explicit create parameter.

#### Scenario: List tool description starts with the exported protocol

- **WHEN** the orchestrator reads `kanban_list`
- **THEN** the exact protocol prefix describes discovery without a slug, explicit slug selection, `kanban_projects`, `kanban_show`, `kanban_edit`, `kanban_link`, `kanban_unlink` and `kanban_create_graph` with node identity, description, priority, project, existing or temporary parents, an explicit worktree request when a separate copy is needed, idempotency keys and no creation in Running, Done or Review

#### Scenario: Protocol names the default project and diagnostics

- **WHEN** an unassigned Ready card cannot start
- **THEN** the protocol explains `kanban_diagnostics`, the board default project and refusal without a configured project

#### Scenario: Worker prompt gains the three lines and not the orchestrator text

- **WHEN** `buildSessionStartPrompt` prepares a worker
- **THEN** it retains `Before other board actions, call kanban_show for this card.`, `Do not call a terminal tool while the work described on this card is unfinished.` and `Follow-up work is a new card via kanban_create or kanban_create_graph.` with follow-ups limited to distinct work
- **AND** it lists worker terminal tools and `Do not call kanban_unblock. Do not kanban_move a card other than this one.`

#### Scenario: Heartbeat sentence remains

- **WHEN** a worker reads its prompt
- **THEN** it includes `kanban_heartbeat with an optional note is optional progress signaling for long steps.`

#### Scenario: Acknowledgement is unambiguous

- **WHEN** the orchestrator reads the list description for a blocked notification
- **THEN** it distinguishes `kanban_comment` from deliberate `kanban_resolve_blocked`, explains the non-worker unblock restriction and does not delay children behind open parents

#### Scenario: Worker receives role-specific instructions

- **WHEN** a ready worker is started
- **THEN** the prompt requires `kanban_acquire_lock` before explicitly conflicting work and explains that a wait ends the attempt without permission to proceed, without including `Orchestrator protocol:`
