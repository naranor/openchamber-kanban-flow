## Design Summary

The agent discovers boards and host projects, then creates or edits a card graph in one atomic service apply. `kanban_create` gains description, priority, and project. A new graph command stores every node’s id under one idempotency key. Ready cards require an explicit project until a later wave adds a board default. Initial columns `running`, `done`, and `review` are rejected. A requested `ready` card with an open parent is rejected instead of rewritten to `todo`. The model reads an orchestrator protocol from the `kanban_list` tool description. Worker sessions also see three extra lines in the session-start prompt. Reading any card stays ungated.

## Alternatives Considered

### Alternative A: Tool descriptions plus a guest-published project catalog

- **Approach**: Add `kanban_list`, `kanban_projects`, `kanban_create_graph`, `kanban_edit`, `kanban_link`, and `kanban_unlink`. The service keeps an in-memory project catalog that panel and page publish from the existing `onProjects` subscription. Graph create is one domain command with caller-supplied ids. Orchestrator text is a domain constant copied into the `kanban_list` description. Worker prompt gains show-first, do-not-finish-early, and follow-up-via-create lines.
- **Pros**: Matches the plugin the model actually sees. Does not call a model. Does not use the banned `listProjects` identifier. Does not invent a board default project. Replay returns the stored id layout. Human create keeps the living ready-to-todo demotion.
- **Cons**: The catalog is empty until a surface has published a snapshot. Service restart drops the snapshot until the next publish. The protocol string is duplicated in the plugin because the plugin bundle cannot import `src/domain`.
- **Why not chosen**: This is the chosen approach.

### Alternative B: Service host `instructions.set` plus a new SDK project method

- **Approach**: On service start, call `setInstructions(null, protocol)`. Add a service-host method that returns projects, and a `GET /v1/projects` route over that method.
- **Pros**: One protocol channel with a directory of `null`. Projects would be available with no UI surface.
- **Cons**: `ServiceHost` has no project method (`SERVICE_HOST_METHODS` is sessions, instructions, panels, settings, status, marks). `instructions.set` is capped at 4096 characters and would replace host instructions for a directory. The living source scan forbids the identifier `listProjects` in `src/`. Shipping this needs an SDK change this repo does not own.
- **Why not chosen**: The host API required for a UI-free project list does not exist, and global instructions can overwrite operator text.

### Alternative C: Many `kanban_create` calls composed in the plugin

- **Approach**: The plugin loops `createCard` then `linkCardParent`, and records child ids in the existing one-card `idempotencyKeys` map by stuffing a JSON blob into the string value.
- **Pros**: No new apply type.
- **Cons**: A crash between creates leaves a partial graph. `linkCardParent` silently demotes `ready` to `todo`, which is the G4 bug. A stringly JSON value fights the persistence rule that map values are card ids. Replay of one key cannot return a layout of several ids without a new field anyway.
- **Why not chosen**: It is not atomic, and it keeps the silent column rewrite.

## Agreed Approach

Alternative A. Owner decision D5=C is implemented only as “explicit `assigneeProjectId`, otherwise reject a `ready` create”. The board default project is not added. Owner decision D7’s read half is implemented by list and show ignoring `assigneeSessionId`. Write roles stay out of scope.

Project catalog source, confirmed in code: `createServiceHost` cannot list projects. Guest code already receives projects through `host.onProjects` in `src/host/projects.ts`. The service stores the latest `ready` or `error` snapshot in memory only. `loading` does not publish and does not clear a prior ready snapshot.

Protocol channel, confirmed in code: the OpenCode plugin returns tool descriptions and cannot import the domain. `SESSION_START_PROTOCOL` is only inside the worker prompt built by `buildSessionStartPrompt`. The orchestrator (the user session that has tools and no card) sees tool descriptions, so the protocol lives there. A test locks the plugin description to the domain constant.

Graph shape: nodes carry `tempId`, `title`, `columnId`, optional `description`, `priority`, `assigneeProjectId`, and `parentTempIds`. Parents may be other temp ids in the same call or ids already on the board. The service supplies real ids from `newId` on a miss. The domain does not generate ids. One apply writes every card or writes nothing. A repeated key whose every stored card still exists returns that layout and does not write. A key whose card is gone is a miss, same as single-card idempotency. `deleteCard` drops graph-map entries that mention the deleted id so a later miss does not duplicate survivors.

Column rules for agent create and for every graph node, judged against the final parent set: `running`, `done`, and `review` throw. `ready` without a non-blank project throws `Project is required to create a ready card`. `ready` with an open parent throws and does not store `todo`. Human `createCard` without `agentPlacement: true` still demotes, because `board-dispatcher` requires that success path. `kanban_link` keeps living `linkCardParent` demotion; graph create does not use that demotion.

## Key Decisions

- No default board slug. Omitted `boardSlug` on `kanban_list` lists boards. A blank slug is an error. The tool must not substitute `default`.
- No board default project field in this change.
- `kanban_projects` and board-discovery `kanban_list` do not go through the helper that forces `boardSlug` to be required.
- `agentPlacement: true` is set by the plugin, not by the model, so the model cannot turn the gate off. Graph create is always the agent policy because it is its own command.
- Unknown project ids are stored as given. The catalog is how the agent chooses an id. This change does not reject an explicit id that is missing from a stale catalog.
- Description is stored verbatim when the key is present, and stays `''` when the key is absent, matching `TaskCard`.
- Priority uses the living integer rules (`parsePriority` for strings, `Number.isInteger` for numbers). No new range cap.
- Partial edit is a new command `editCardFields`. `updateCard` stays a full title/description/priority replace for the UI.
- Plugin tool count becomes 22. `APPLY_TYPES` length becomes 41 (`createCardGraph`, `editCardFields`).
- Built `plugin/index.js` is regenerated with `bun run build` because OpenChamber copies the bundle.

## Open Questions

None. The two queue questions are resolved above: the service has no project list of its own, and the protocol is delivered by the `kanban_list` description plus three worker-prompt lines.
