## Context

OpenCode calls the plugin in `src/plugin/index.ts`. Every current tool requires `boardSlug` and posts `POST /v1/apply` or `GET /v1/cards/:id`. `kanban_create` forwards title, column, and optional pin/parents, and the domain stores `description: ''`. `createCard` rewrites `ready` to `todo` when a parent is open. `idempotencyKeys` maps one trimmed key to one card id. `linkCardParent` and `unlinkCardParent` exist for the UI and are not plugin tools. `updateCard` replaces title, description, and priority and does not change `assigneeProjectId`. `GET /v1/boards` already returns slug, name, description, and archived. Show JSON omits `priority` and `assigneeProjectId`.

`ServiceHost` (`service-host.d.ts`) has no project catalog method. Guest surfaces already subscribe with `host.onProjects`. A source scan forbids the identifier `listProjects` anywhere under `src/`. `SESSION_START_PROTOCOL` is two sentences inside `buildSessionStartPrompt`. The plugin bundle must not import packages or `../` modules.

Owner locks: D5=C without the W2 board default (explicit project or reject `ready`). D7 read half: any session may read any card. Out of scope: auto-decompose (W3), dispatcher readiness and the board default (W2), write roles (W6).

## Goals / Non-Goals

**Goals:**

- One fake session lists boards, reads projects, and creates a three-node graph with descriptions, priorities, and a project in one call.
- The same idempotency key returns the same temp-id to card-id layout and does not insert cards.
- Nodes with no open parent, column `ready`, and a project stay in `ready`.
- The model can read the orchestrator protocol from `kanban_list`.
- The agent can edit description, priority, and project, and can link or unlink existing cards.

**Non-Goals:**

- Board setting “default project”, idle-dispatcher reasons, `maxConcurrentRunning`.
- Model-driven triage decompose, join, or moving a parent when children finish.
- Hiding tools from worker sessions.
- Completing a card because QA children exist.
- Calling `instructions.set` or adding a host project RPC.

## Decisions

Alternatives B and C from `brainstorm.md` are rejected: the service host has no project RPC and `instructions.set` can overwrite operator text, and a plugin loop of `createCard` plus `linkCardParent` is not atomic and still demotes `ready`.

1. **Project catalog is memory on the service, filled by the guest.** `POST /v1/project-catalog` accepts `{ projects: [{ id, name, directory }] }` or `{ unavailable: true, message }`. `GET /v1/projects` returns `{ projects }` or `503` with `{ error }`. Never-published and last-error both use the error message (`Project catalog is unavailable` when nothing was published). `loading` is not posted and does not wipe a ready snapshot. The catalog is not written into `board-document.json` and is not a default assignee. Both panel and page go through `createBoardReady`, so both publish. A failed publish does not change the board and does not start a retry loop; the next snapshot posts again.

2. **Agent column policy is opt-in on `createCard` and mandatory on `createCardGraph`.** Plugin `kanban_create` always sends `agentPlacement: true` (not a model argument). Absent flag keeps living demotion so `board-dispatcher` “demoted ready create does not wake” still holds. Agent policy throws, in order after the living title/column/id/parent checks: `Cannot create a card in running`; `Use kanban_complete to move a card to done`; `Use kanban_request_review to move a card to review`; `Project is required to create a ready card`; `Cannot create a ready card while direct parents are open: ` plus `"title" (id)` refs. `triage`, `todo`, `blocked`, and `archived` stay creatable. Graph nodes use the same throws against the final parent set (other nodes’ requested columns count). Closed columns remain `done` and `archived`.

3. **Graph command is one pure function.** `createCardGraph(board, input)` in `src/domain/agentGraph.ts`. Input includes service-supplied `{ tempId, cardId }[]`, one `nowIso`, optional trimmed idempotency key, and nodes. The function validates, creates cards without parents, then sets `parentIds` without calling `linkCardParent` (that call would demote). It records `graphIdempotencyKeys` as a null-prototype map of trimmed key to the ordered `{ tempId, cardId }[]`. The service, on a full hit, returns `200` with `graphCards` and does not call `newId`, `nowIso`, write, or emit. On a miss or a stale key (any mapped card missing), it allocates ids, applies once, writes once, emits once. Payload differences on a hit are ignored. Temp ids must be unique, non-blank, and must not equal an existing card id or another node’s card id.

4. **Partial edit is `editCardFields`.** At least one of `title`, `description`, `priority`, `assigneeProjectId`. Omitted keys stay. `description` is verbatim. `priority: null` removes the key. `assigneeProjectId: null` uses `clearCardAssignee` (rejects an open run, clears session). A non-blank project uses `setCardAssignee` storage. Events: `card.updated` when a content key is present, then `card.assigned` or `card.unassigned` when the project id actually changes.

5. **Protocol text.** Domain exports `ORCHESTRATOR_PROTOCOL`. `kanban_list` description starts with that exact string. `SESSION_START_PROTOCOL` keeps its two sentences and appends three lines: show this card first, do not terminal-complete unfinished work, follow-up is `kanban_create` or `kanban_create_graph`. The orchestrator string is not inserted into the worker prompt. A test reads the domain export and the plugin description.

6. **Read path.** `GET /v1/boards/:slug/cards` returns columns and every task (`id`, `title`, `columnId`, plus `priority` and `assigneeProjectId` when set). Show JSON and `showContent` add `priority` and `assigneeProjectId` when set, never as null. Neither route checks `assigneeSessionId`.

## Risks / Trade-offs

- [Catalog empty until a surface publishes] → `kanban_projects` returns `Project catalog is unavailable`. Ready create still requires an explicit id the caller already has. No substitute id is inserted.
- [Restart drops the catalog] → same unavailable error. The next guest snapshot republishes. Not persisted, so it cannot be mistaken for a board default.
- [Protocol drift between domain and plugin] → one test asserts the plugin description starts with the exported constant.
- [Graph parents cannot be `ready` if the parent node is also new and open] → the agent must request `todo` for those children. The acceptance graph is one `ready` root plus children in `todo`, or `ready` children of an already closed card.
- [`kanban_link` still demotes] → documented. Graph create does not use it. Changing link demotion would fight `card-dependencies`.
- [APPLY_TYPES length tests] → five tests assert 39 and must expect 41.

## Migration Plan

No document migration beyond parse/serialize of optional `graphIdempotencyKeys`. Old documents omit the key. Deploy is the usual service plus rebuilt `plugin/index.js`. Rollback is reverting the commit; unknown apply types from newer clients would 400 on an old service, and old clients ignore the new tools.

## Open Questions

None.
