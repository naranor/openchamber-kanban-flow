## ADDED Requirements

### Requirement: Orchestrator protocol constant and worker intake lines

The domain MUST export `ORCHESTRATOR_PROTOCOL` as this exact string, including newlines:

```
Orchestrator protocol:
Discover boards with kanban_list without boardSlug. Pass the chosen boardSlug on every other board tool. There is no default board.
Read projects with kanban_projects. Creating a card in ready requires assigneeProjectId set to one of those ids. Omitting the project is rejected. This version has no board default project.
Create linked cards with one kanban_create_graph call. Each node has tempId, title, columnId, and carries description, priority, and assigneeProjectId. Put decisions in the node description. parentTempIds name temp ids in this call or existing card ids. A node whose parents are open must use columnId todo, not ready. Send idempotencyKey; a repeat of that key returns the same ids and creates no cards.
Read any card with kanban_list or kanban_show. Edit description, priority, or project with kanban_edit. Link or unlink existing cards with kanban_link and kanban_unlink.
Do not create cards in running, done, or review.
```

`buildSessionStartPrompt` MUST NOT include `ORCHESTRATOR_PROTOCOL`. The static protocol block MUST still start with the living two sentences (`End this card with one terminal tool: kanban_complete, kanban_request_review, or kanban_block.` and `kanban_heartbeat with an optional note is optional progress signaling for long steps.`) and MUST then include, in order, these three lines: `Before other board actions, call kanban_show for this card.`; `Do not call a terminal tool while the work described on this card is unfinished.`; `Follow-up work is a new card via kanban_create or kanban_create_graph.` The plugin `kanban_list` description MUST start with `ORCHESTRATOR_PROTOCOL`. The service MUST NOT call `instructions.set` for this text.

#### Scenario: Worker prompt gains the three lines and not the orchestrator text

- **WHEN** `buildSessionStartPrompt` runs for a ready card
- **THEN** the protocol block contains the two living sentences and the three new lines in that order, and does not contain `Orchestrator protocol:`

#### Scenario: List tool description starts with the exported protocol

- **WHEN** the plugin tool `kanban_list` description and `ORCHESTRATOR_PROTOCOL` are compared
- **THEN** the description starts with that exact constant

#### Scenario: Heartbeat sentence remains

- **WHEN** `buildSessionStartPrompt` runs
- **THEN** the prompt still contains `kanban_heartbeat with an optional note is optional progress signaling for long steps.`
