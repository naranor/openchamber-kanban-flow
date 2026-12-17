## ADDED Requirements

### Requirement: Session role for plugin writes

The domain MUST export `classifySessionRole(catalog, sessionId)`. A blank `sessionId` MUST yield `{ kind: 'orchestrator' }` and MUST NOT be used by write tools. The scan MUST consider only non-archived boards and only cards with `columnId === 'running'` whose `assigneeSessionId` equals `sessionId`. Zero matches MUST yield `{ kind: 'orchestrator' }`. One match MUST yield `{ kind: 'worker', boardSlug, cardId }` for that card. More than one match MUST yield `{ kind: 'ambiguous' }`. `GET /v1/session-role?sessionId=` MUST require bearer auth and MUST return that classification as JSON. Write tools MUST read the caller from the execute context key `sessionID`, or `sessionId` when `sessionID` is absent. A write tool with a blank caller MUST return content `Caller session is required` and MUST NOT call the service. A write tool whose classification is `ambiguous` MUST return content `Ambiguous worker session` and MUST NOT apply. Apply and attachment POST MUST send top-level `callerSessionId` when the caller is non-blank. When `callerSessionId` is absent, apply MUST NOT apply the worker gate. When it is present, the service MUST classify again and MUST refuse a worker with the same content strings as the plugin, without writing.

#### Scenario: Running assignee is a worker

- **WHEN** non-archived board `ops` has one `running` card `c1` with `assigneeSessionId` `ses-1` and `classifySessionRole` runs for `ses-1`
- **THEN** the result is `{ kind: 'worker', boardSlug: 'ops', cardId: 'c1' }`

#### Scenario: Session without a running card is an orchestrator

- **WHEN** no running card has `assigneeSessionId` `ses-2`
- **THEN** `classifySessionRole` returns `{ kind: 'orchestrator' }`

#### Scenario: Two running cards are ambiguous

- **WHEN** two running cards on one or more boards share `assigneeSessionId` `ses-1`
- **THEN** classification is `{ kind: 'ambiguous' }` and a write tool returns `Ambiguous worker session` without apply

### Requirement: Worker write allowlist

A worker MUST be allowed to apply `addAgentComment`, `addComment`, `blockCard`, `completeCard`, `requestReview`, `heartbeatCard`, `editCardFields`, and `moveCard` only when the command card id is the worker card. `createCard` MUST be allowed only when `parentIds` includes that card id. `createCardGraph` MUST be allowed only when every node is a descendant of that card id through `parentIds` or `parentTempIds` in the same call. `linkCardParent` and `unlinkCardParent` MUST be allowed only when `parentId` is that card id. Attachment POST MUST be allowed only when the target card id is that card id. `unblockCard` and `resolveBlockedCard` MUST be refused with content `Worker cannot unblock a card` and no write. `moveCard` of any other card MUST be refused with content `Worker cannot move another card` and no write. Every other apply type MUST be refused with content `Worker cannot use this command` and no write. An orchestrator MUST be allowed to call every write tool that already exists, including `kanban_unblock`.

#### Scenario: Worker cannot unblock

- **WHEN** session `ses-1` is the worker of running card `c1` and calls `kanban_unblock` for any card
- **THEN** the tool content is `Worker cannot unblock a card` and no apply is sent

#### Scenario: Worker cannot move a foreign card

- **WHEN** that worker calls `kanban_move` for a card other than `c1`
- **THEN** the tool content is `Worker cannot move another card` and no apply is sent

#### Scenario: Worker comments and creates a child of its card

- **WHEN** that worker calls `kanban_comment` on `c1` and `kanban_create` with `parentIds` containing `c1`
- **THEN** both applies are sent with `callerSessionId` `ses-1`

#### Scenario: Orchestrator unblocks and the card is claimed

- **WHEN** session `ses-9` has no running card, a specified blocked card with `blockType` `needs_input` and no `assigneeSessionId` is unblocked by `kanban_unblock`, the destination is `ready`, and a claim slot is free
- **THEN** apply uses `unblockCard` and the following claim pass starts that card

### Requirement: kanban_resolve_blocked tool

`kanban_resolve_blocked` MUST accept `{ cardId, decision, assigneeProjectId? }`. It MUST be refused for a worker before apply. For an orchestrator it MUST `POST /v1/apply` `{ type: 'resolveBlockedCard', input: { id: cardId, decision, assigneeProjectId? } }` with `callerSessionId` and without `nowIso`. Blank `decision` MUST return `Decision is required` and MUST NOT POST.

#### Scenario: Orchestrator resolve sends the command

- **WHEN** an orchestrator calls `kanban_resolve_blocked` with a non-blank decision and `assigneeProjectId` `p2`
- **THEN** the apply type is `resolveBlockedCard` and the input includes that decision and `p2`

### Requirement: Show includes completion summary

`GET /v1/cards/:id` MUST include `completionSummary` when that key is set on the card and MUST omit it when unset. `kanban_show` MUST print `Completion summary: <value>` when the JSON includes it. This read MUST NOT depend on the caller role. The Children index MUST still omit child report bodies.

#### Scenario: Done child show prints completion summary

- **WHEN** `kanban_show` runs for a card with `completionSummary` `shipped`, `workReport` `built it`, comments, and attachments, from either a worker or an orchestrator
- **THEN** the content includes `Completion summary: shipped`, `Work report: built it`, the comment text, and an `Attachment:` line

### Requirement: Protocol names the role and blocked diagnostics

`SESSION_START_PROTOCOL` MUST include the sentence `Do not call kanban_unblock. Do not kanban_move a card other than this one.` `ORCHESTRATOR_PROTOCOL` MUST name `kanban_resolve_blocked` and MUST say that diagnostics also report blocked cards. The plugin copy of `ORCHESTRATOR_PROTOCOL` MUST stay equal to the domain export.

#### Scenario: Worker prompt forbids unblock

- **WHEN** `buildSessionStartPrompt` runs for a card
- **THEN** the prompt contains `Do not call kanban_unblock`

## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these twenty-five tool ids: `kanban_approve_review`, `kanban_attach`, `kanban_attachment_read`, `kanban_block`, `kanban_clarify`, `kanban_comment`, `kanban_complete`, `kanban_create`, `kanban_create_graph`, `kanban_decompose`, `kanban_diagnostics`, `kanban_edit`, `kanban_goal_verdict`, `kanban_heartbeat`, `kanban_link`, `kanban_list`, `kanban_move`, `kanban_projects`, `kanban_reject_review`, `kanban_request_review`, `kanban_request_triage`, `kanban_resolve_blocked`, `kanban_show`, `kanban_unblock`, and `kanban_unlink`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`. The plugin and service MUST NEVER call a model or import `src/host/generate.ts`. No new manifest capabilities are required for these tools.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, token, or board slug.

`kanban_list` and `kanban_projects` MUST NOT use the helper that adds required `boardSlug`. Every other tool MUST still require a non-blank `boardSlug`.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the twenty-five locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

### Requirement: kanban_unblock tool

`kanban_unblock` MUST accept `{ cardId: string }` only. A worker caller MUST be refused before HTTP with content `Worker cannot unblock a card`. An orchestrator MUST `POST /v1/apply` `{ type: 'unblockCard', input: { id: cardId } }` with `callerSessionId` and no `nowIso`. Domain errors such as `Card must be in Blocked to unblock` MUST surface as tool error content without mutating the board on failure.

#### Scenario: Unblock applies unblockCard wire

- **WHEN** an orchestrator runs `kanban_unblock` for a card in `blocked`
- **THEN** the service applies `unblockCard` and tool content reports success

#### Scenario: Unblock on non-blocked card surfaces domain error

- **WHEN** an orchestrator runs `kanban_unblock` for a card in `ready`
- **THEN** tool content includes `Card must be in Blocked to unblock` and no successful apply occurs

#### Scenario: Worker unblock does not apply

- **WHEN** a worker runs `kanban_unblock`
- **THEN** the content is `Worker cannot unblock a card` and no apply is sent
