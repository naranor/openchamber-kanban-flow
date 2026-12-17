## MODIFIED Requirements

### Requirement: Orchestrator protocol constant and worker intake lines

The domain MUST export `ORCHESTRATOR_PROTOCOL` as this exact string, including newlines:

```
Orchestrator protocol:
Discover boards with kanban_list without boardSlug. Pass the chosen boardSlug on every other board tool. There is no default board.
Read projects with kanban_projects. A ready card uses the agent's assigneeProjectId when set. When the agent omits the project, the board default project is used if that setting is set. Creating a ready card is rejected when both are unset.
Create linked cards with one kanban_create_graph call. Each node has tempId, title, columnId, and carries description, priority, and assigneeProjectId. Put decisions in the node description. parentTempIds name temp ids in this call or existing card ids. A node whose parents are open must use columnId todo, not ready. Send idempotencyKey; a repeat of that key returns the same ids and creates no cards.
Read any card with kanban_list or kanban_show. Edit description, priority, or project with kanban_edit. Link or unlink existing cards with kanban_link and kanban_unlink.
Read why starts are not happening with kanban_diagnostics. It reports an unset maxConcurrentRunning, a missing project, an open parent, or a future schedule.
Do not create cards in running, done, or review.
```

`buildSessionStartPrompt` MUST NOT include `ORCHESTRATOR_PROTOCOL`. The static protocol block MUST still start with the living two sentences (`End this card with one terminal tool: kanban_complete, kanban_request_review, or kanban_block.` and `kanban_heartbeat with an optional note is optional progress signaling for long steps.`) and MUST then include, in order, these three lines: `Before other board actions, call kanban_show for this card.`; `Do not call a terminal tool while the work described on this card is unfinished.`; `Follow-up work is a new card via kanban_create or kanban_create_graph.` The plugin `kanban_list` description MUST start with `ORCHESTRATOR_PROTOCOL`. The plugin copy of the constant MUST equal the domain export. The service MUST NOT call `instructions.set` for this text.

#### Scenario: Worker prompt gains the three lines and not the orchestrator text

- **WHEN** `buildSessionStartPrompt` runs for a ready card
- **THEN** the protocol block contains the two living sentences and the three new lines in that order, and does not contain `Orchestrator protocol:`

#### Scenario: List tool description starts with the exported protocol

- **WHEN** the plugin tool `kanban_list` description and `ORCHESTRATOR_PROTOCOL` are compared
- **THEN** the description starts with that exact constant

#### Scenario: Heartbeat sentence remains

- **WHEN** `buildSessionStartPrompt` runs
- **THEN** the prompt still contains `kanban_heartbeat with an optional note is optional progress signaling for long steps.`

#### Scenario: Protocol names the default project and diagnostics

- **WHEN** `ORCHESTRATOR_PROTOCOL` is read
- **THEN** it contains `board default project` and `kanban_diagnostics` and does not contain `This version has no board default project`
