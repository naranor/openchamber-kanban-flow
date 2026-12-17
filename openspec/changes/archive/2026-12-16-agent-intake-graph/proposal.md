## Why

An agent given a task cannot find a board, cannot see host projects, and cannot create linked cards that carry a description, a priority, and a project. `kanban_create` stores an empty description, a ready card with an open parent is stored as todo, and a repeated idempotency key returns one card id rather than a graph. The model only sees a two-line worker protocol, so it never fans work out. This change adds discovery, an atomic idempotent graph, card edits, and that protocol. A board default project, auto-decompose, and write roles stay in later waves.

## What Changes

**Board and card discovery**
- From: every tool requires `boardSlug`, and there is no list tool.
- To: `kanban_list` with no `boardSlug` lists boards; with a slug it lists that board’s columns and cards. It does not substitute `default`.
- Reason: the agent has to discover a slug before it can pass one.
- Impact: non-breaking for existing tools, which still require `boardSlug`.

**Projects**
- From: the agent cannot read host projects. The service host has no project method, and `src/` must not mention `listProjects`.
- To: guest surfaces publish the `onProjects` snapshot to an in-memory catalog; `kanban_projects` reads it. Empty or failed catalog is an error, not a guessed id.
- Reason: D5 needs an explicit project id. W2 owns the board default.
- Impact: non-breaking. The catalog is not stored on the board.

**Create fields and ready gate**
- From: create stores `description: ''`, ignores priority and project, and rewrites `ready` to `todo` when a parent is open. `running`, `done`, and `review` are accepted.
- To: agent create accepts description, priority, and `assigneeProjectId`. `ready` without a project, or `ready` with an open parent, is rejected. `running`, `done`, and `review` are rejected. Human create without the agent flag still demotes.
- Reason: G3 and G4. Silent column rewrite hides a card the agent thought was ready.
- Impact: agent creates that used those columns start failing with a named tool. UI create is unchanged.

**Atomic graph**
- From: one `kanban_create` per card; parents must already exist; replay returns one id and ignores the new payload.
- To: `kanban_create_graph` creates every node and its parent links in one apply. The same key returns the same temp-id layout and writes nothing.
- Reason: G5 and G6. A partial graph cannot be the success path.
- Impact: additive command. Single-card keys stay on `idempotencyKeys`.

**Edit and links**
- From: no agent edit, no agent link or unlink. `updateCard` replaces the whole text triple and does not set the project.
- To: `kanban_edit` patches description, priority, and project. `kanban_link` and `kanban_unlink` call the living domain commands.
- Reason: G3. The agent must fix a card after create.
- Impact: additive. UI `updateCard` is unchanged. Link demotion stays as it is today.

**Protocol**
- From: session start names only the three terminal tools and heartbeat.
- To: `kanban_list` carries the orchestrator protocol. Session start keeps those two sentences and adds show-first, do not finish unfinished work, and follow-up via create.
- Reason: G1 and G28. The user session never receives the worker prompt.
- Impact: worker prompts grow by three lines. No model call is added.

## Capabilities

### New Capabilities

- `agent-card-graph`: atomic multi-node create, parent links inside the call, and whole-graph idempotency.
- `agent-project-catalog`: in-memory host project snapshot published by guest surfaces and read by the agent.

### Modified Capabilities

- `agent-board-tools`: list, projects, graph, edit, link, unlink, create fields, show fields, tool count, protocol text on `kanban_list`.
- `card-creation`: optional description, priority, and project on `createCard`; agent placement rejects instead of demoting.
- `card-editing`: partial `editCardFields` for description, priority, and project.
- `card-dependencies`: agent link and unlink call the living commands and do not add a second column policy.
- `board-service`: graph and edit apply types, card list route, project catalog routes, show JSON fields.
- `board-persistence`: `graphIdempotencyKeys` round-trip and delete cleanup.
- `session-start`: three extra protocol lines; orchestrator text stays out of the worker prompt.

## Impact

- `src/plugin/index.ts`, rebuilt `plugin/index.js`.
- `src/domain/board.ts`, new `src/domain/agentGraph.ts`, `src/domain/events.ts`, `src/domain/index.ts`.
- `src/service/app.ts` (`APPLY_TYPES` 39 → 41).
- `src/store/boardRepository.ts`.
- `src/ui/boardReady.ts` publishes the project snapshot.
- Tests: plugin tool list, five `APPLY_TYPES` length assertions, new graph/catalog/protocol tests.
- No new manifest capability. No `listProjects` identifier. No board default project. No new numeric limit.
