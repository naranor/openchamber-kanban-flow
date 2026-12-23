# agent-board-tools Specification

## Purpose

Eleven OpenCode plugin tools (`kanban_create|show|comment|move|complete|heartbeat|request_review|approve_review|reject_review|block|unblock`) discover the keep-running board service via `OPENCHAMBER_SERVICE_DATA_DIR`/`listen.json`, authenticate with Bearer, and mutate or read the sole board document without guest storage access.

## Requirements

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

### Requirement: kanban_create tool

`kanban_create` MUST accept JSON Schema input `{ boardSlug: string, title: string, columnId: string, idempotencyKey?: string, description?: string, priority?: number | string, assigneeProjectId?: string, tenant?: string, parentIds?: string[], skills?: string[], model?: string, modelProvider?: string, goal?: boolean, goalMoveLimit?: number }` (no `id`). The schema MUST NOT expose `agentPlacement`. The plugin MUST send `agentPlacement: true` on every apply. It MUST reject blank `boardSlug.trim()`, blank `title.trim()`, and unknown `columnId` with error content and no board change. If `idempotencyKey` is present and `typeof` is not `'string'`, the tool MUST return error content naming `Invalid apply wire` and MUST NOT POST. When `idempotencyKey` is missing, `null`, or a string blank after trim, the tool MUST omit the field from apply input. When it is a non-blank string after trim, the tool MUST forward the trimmed string. `description` MUST be forwarded only when the key is present and the value is a string; a non-string MUST be `Invalid apply wire` with no POST. `priority` MUST be forwarded when the key is present and the value is a number, a string, or `null`; any other type MUST be `Invalid apply wire` with no POST. `assigneeProjectId` MUST be forwarded when the key is present and the value is a string or `null`; any other type MUST be `Invalid apply wire` with no POST. On success it MUST `POST /v1/apply` with body `{ boardSlug, command: { type: 'createCard', input: { title, columnId, agentPlacement: true } } }` plus the optional fields above only when forwarded, (service injects `id` and `nowIso` on actual creates) and return content that includes the response top-level `cardId` (new or existing). `running`, `done`, and `review` MUST be rejected by the agent placement rules. A replay success content MUST include that `cardId` and MUST NOT consist solely of a `notice` string.

#### Scenario: Create card through the service

- **WHEN** `kanban_create` runs with non-blank `boardSlug`, non-blank title, and a valid `columnId` of `todo`
- **THEN** the service apply path creates the card on that board with `agentPlacement: true`, persists via the single write helper, and the tool content includes the new card id from `cardId`

#### Scenario: Description priority and project are forwarded

- **WHEN** `kanban_create` runs with `description` `Do the work`, `priority` `2`, and `assigneeProjectId` `p1` on column `todo`
- **THEN** apply input includes those three fields and `agentPlacement: true`, and the stored card has that description, priority `2`, and project `p1`

#### Scenario: Blank title or unknown column is rejected

- **WHEN** `kanban_create` runs with blank title or an unknown `columnId` (and a non-blank `boardSlug`)
- **THEN** the tool returns error content and the board document is unchanged

#### Scenario: Optional idempotency key is forwarded

- **WHEN** `kanban_create` runs with non-blank trimmed `idempotencyKey` `agent-k1`
- **THEN** apply input includes `idempotencyKey: "agent-k1"` and success content includes the returned `cardId`

#### Scenario: Blank idempotency key is omitted

- **WHEN** `kanban_create` runs with `idempotencyKey: "  "`
- **THEN** apply input omits `idempotencyKey`

#### Scenario: Non-string idempotency key is rejected locally

- **WHEN** `kanban_create` runs with `idempotencyKey` set to a number
- **THEN** the tool returns error content naming `Invalid apply wire` and does not POST

#### Scenario: Replay returns prior cardId

- **WHEN** `kanban_create` already created a card with key `agent-k1` and a later `kanban_create` uses the same key with a different non-empty title
- **THEN** success content includes the original `cardId` and does not consist solely of a `notice`

#### Scenario: Agent create of ready without a project is rejected

- **WHEN** `kanban_create` requests `columnId` `ready` and omits `assigneeProjectId`
- **THEN** the tool content is `Project is required to create a ready card` and the board is unchanged

### Requirement: kanban_show tool

`kanban_show` MUST accept `{ boardSlug: string, cardId: string }`, call `GET /v1/cards/:id?boardSlug=<boardSlug>`, and on 404 return error content with no write. On 200 it MUST format content from show JSON including `{ id, title, description, status, comments, parents }` where `comments` is `[]` when none; each parent is `{ id, title, columnId, completionSummary?, lastCompletedRun? }` with `completionSummary` included only when that key is set on the parent and the parent `columnId` is `done` or `archived`, and `lastCompletedRun?: { summary?: string, handoff?: CompletionHandoff }` using the same last-completed-attempt rule as session start (any parent column) or `completionSummary`-fallback (done/archived only) — omit when neither applies; handoff text MUST appear only inside run-attempt and `lastCompletedRun` structures, never as a top-level card `handoff` field. After the status/comments/parents block it MUST include, only when set on the requested card and never as `null`: `Review summary: <verbatim>`, `Review return reason: <verbatim>`, then optional `Block type: <blockType>`, `Block reason: <verbatim>`, `Block retry count: <n>`, and `Blocked from review: true` (omit each key when absent). When `triageDecomposedChildIds` is set on the card, content MUST include the line `Triage decomposed children: <comma-separated ids>`; when absent, that line MUST be omitted. After review and block lines it MUST format `runAttempts` oldest→newest (outcome, times, summary, handoff JSON when present) when set on the card (omit the run-attempt block when absent).

#### Scenario: Show returns locked fields including parent completion texts

- **WHEN** `kanban_show` runs for a card whose parents include a `done` card with `completionSummary` and a `todo` parent without one
- **THEN** content includes title, description, status, comments, both parents’ id/title/columnId, and `completionSummary` only for the done parent

#### Scenario: Show orders review then block then run attempts

- **WHEN** `kanban_show` runs for a card with `reviewSummary`, `blockReason`, `blockRetryCount`, and two closed attempts
- **THEN** review lines appear before block lines and run-attempt formatting appears after block lines

#### Scenario: Show returns runAttempts and parent lastCompletedRun

- **WHEN** `kanban_show` runs for a card with two closed attempts and a parent with a last `completed` attempt carrying handoff
- **THEN** content lists attempts in order after block fields and each parent's `lastCompletedRun` after the parents block with pretty-printed handoff when set

#### Scenario: Show includes triage decomposed children line when set

- **WHEN** `kanban_show` runs for a card with `triageDecomposedChildIds: ['c1','c2']`
- **THEN** content includes `Triage decomposed children: c1,c2`

#### Scenario: Unknown cardId fails without writing

- **WHEN** `kanban_show` runs for a missing card id on a valid boardSlug
- **THEN** the tool returns error content and no document write occurs

---

### Requirement: kanban_comment tool

`kanban_comment` MUST accept `{ cardId, author, text }`, require non-blank `author.trim()` and `text.trim()`, and `POST /v1/apply` `{ type: 'addAgentComment', input: { id: cardId, author, text } }`. The comment MUST land in the same `comments[]` journal as human comments with `authorKind: 'agent'`. The service MUST NOT invent a default author.

#### Scenario: Agent comment appends with authorKind agent

- **WHEN** `kanban_comment` runs with non-blank author and text for an existing card
- **THEN** the card’s `comments` gains one entry with that author, `authorKind: 'agent'`, verbatim text, and a `card.commented` event with `authorKind: 'agent'`

#### Scenario: Blank author or text is rejected

- **WHEN** `kanban_comment` runs with blank author or blank text
- **THEN** the tool returns error content naming the required field and the board is unchanged

---

### Requirement: kanban_move tool column gate

`kanban_move` MUST accept `{ cardId, columnId }`. It MUST reject `done` naming `kanban_complete`, `blocked` naming `kanban_block`, `archived` as unavailable via this tool, and `review` naming `kanban_request_review`, with no apply. A blocked source MUST apply `moveCard` to `triage` and MUST reject every other target naming `kanban_unblock`. Any other column MUST apply `moveCard` and MUST return a `column-placement` refusal without persisting. This gate MUST NOT apply to raw human `moveCard`.

#### Scenario: Move to done is rejected naming kanban_complete

- **WHEN** `kanban_move` targets `done`
- **THEN** the tool error content names `kanban_complete` and no apply request is sent

#### Scenario: Move to blocked or archived points to slice 14

- **WHEN** `kanban_move` targets `blocked` from a non-blocked column, targets `archived`, or runs for a card already in `blocked` targeting `ready`
- **THEN** `blocked` names `kanban_block`, a blocked source targeting `ready` names `kanban_unblock`, `archived` states the move is not available via this tool, and no apply request is sent

#### Scenario: Move to blocked names kanban_block

- **WHEN** `kanban_move` targets `blocked` from a non-blocked source column
- **THEN** the tool error content names `kanban_block` and no apply request is sent

#### Scenario: Move while source is blocked names kanban_unblock

- **WHEN** `kanban_move` runs for a card in `blocked` targeting `ready`
- **THEN** the tool error content names `kanban_unblock` and no apply request is sent

#### Scenario: Blocked source to Triage applies moveCard

- **WHEN** `kanban_move` runs for a card in `blocked` targeting `triage`
- **THEN** the service applies `moveCard` to `triage`

#### Scenario: Move to archived is permanently rejected

- **WHEN** `kanban_move` targets `archived`
- **THEN** the tool error content states the move is not available via this tool and no apply request is sent

#### Scenario: Agent move to review is rejected

- **WHEN** `kanban_move` targets `review`
- **THEN** it names `kanban_request_review` and sends no apply request

#### Scenario: Move to an allowed column applies moveCard

- **WHEN** `kanban_move` targets `todo` for an existing card not in `blocked` and `column-placement` allows `todo`
- **THEN** the service applies `moveCard` and persists the status change

#### Scenario: Placement refusal is the domain message

- **WHEN** `kanban_move` targets `ready` for a specified `todo` card whose direct child `b` titled `Beta` is in `todo`
- **THEN** the tool error content is `Cannot move card to Ready while direct children are not Done: "Beta" (b)` and the board is unchanged

---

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

---

### Requirement: kanban_heartbeat tool

`kanban_heartbeat` MUST accept `{ cardId: string, note?: string }` and `POST /v1/apply` `{ type: 'heartbeatCard', input: { id: cardId, note? } }` with `note` omitted when absent, empty, or whitespace-only after trim (whitespace-only MUST NOT error). Domain MUST leave `BoardState` card fields deep-equal to the input board, append `{ kind: 'card.heartbeat', cardId, timestamp, note? }` with `note` present only when a non-blank trimmed note was supplied, and persist via the single write helper. Missing card MUST error without writing. Heartbeat MUST NOT affect column, lease, or dispatcher wake. Tile and `kanban_show` MUST NOT surface heartbeat or note. Timeline MAY show `Heartbeat` or `Heartbeat: <note>` when note is present.

#### Scenario: Heartbeat appends event without changing card fields

- **WHEN** `kanban_heartbeat` runs for an existing `running` card without `note`
- **THEN** the card’s status and fields are unchanged, the event log gains one `card.heartbeat` without `note`, and the document is rewritten once

#### Scenario: Heartbeat with note stores note on the event only

- **WHEN** `kanban_heartbeat` runs with `note: 'compiling'`
- **THEN** the event includes `note: 'compiling'`, card fields are unchanged, and `kanban_show` does not mention the note

#### Scenario: Blank note is treated as omitted

- **WHEN** `kanban_heartbeat` runs with `note: '   '`
- **THEN** the event omits `note` and the tool succeeds

#### Scenario: Heartbeat on missing card fails

- **WHEN** `kanban_heartbeat` runs for an unknown id
- **THEN** the tool returns error content and the document is unchanged

### Requirement: kanban_request_review tool

`kanban_request_review` MUST accept `{ cardId: string, summary: string }`. Before discovery or HTTP it MUST reject `summary.trim() === ''` with content `Review summary is required`. For a non-blank summary it MUST post `{ type: 'requestReview', input: { id: cardId, summary } }`, with no `nowIso`, and return service error or success content without inventing fields.

#### Scenario: Request review validates locally

- **WHEN** `summary` is blank
- **THEN** the tool returns `Review summary is required` and makes no HTTP request

#### Scenario: Request review uses the service wire

- **WHEN** a non-blank summary is supplied
- **THEN** the tool posts the exact request-review wire and the service persists the handoff

### Requirement: kanban_approve_review tool

`kanban_approve_review` MUST accept `{ cardId: string, summary: string }`. Before discovery or HTTP it MUST reject `summary.trim() === ''` with content `Review summary is required`. For a non-blank summary it MUST post `{ type: 'approveReview', input: { id: cardId, summary } }` with no `nowIso`.

#### Scenario: Approve validates locally

- **WHEN** `summary` is blank
- **THEN** the tool returns `Review summary is required` and makes no HTTP request

#### Scenario: Approve posts approveReview

- **WHEN** a non-blank summary is supplied
- **THEN** the tool posts `approveReview` with `id` and `summary` and no `nowIso`

### Requirement: kanban_reject_review tool

`kanban_reject_review` MUST accept `{ cardId: string, columnId: string, reason: string }` with `columnId` limited to `triage`, `todo`, or `ready`. Before discovery or HTTP it MUST reject `reason.trim() === ''` with content `Review remarks are required`. For a non-blank reason it MUST post `{ type: 'rejectReview', input: { id: cardId, columnId, reason } }` with no `nowIso`.

#### Scenario: Reject validates locally

- **WHEN** `reason` is blank
- **THEN** the tool returns `Review remarks are required` and makes no HTTP request

#### Scenario: Reject posts rejectReview

- **WHEN** a non-blank reason and a target column are supplied
- **THEN** the tool posts `rejectReview` with `id`, `columnId`, and `reason` and no `nowIso`

### Requirement: kanban_block tool

`kanban_block` MUST accept JSON Schema input `{ cardId: string, reason: string, blockType?: 'needs_input' | 'dependency' | 'capability' }` only. Before discovery or HTTP it MUST reject `reason.trim() === ''` with error content exactly `Block reason is required` and MUST reject when `blockType` is present and not one of the three literals with error content `Invalid block type`. On valid input it MUST `POST /v1/apply` `{ type: 'blockCard', input: { id: cardId, reason, ...(blockType included only when key present) } }` with no `nowIso` and return service success or error content without inventing fields.

#### Scenario: Block applies blockCard wire

- **WHEN** `kanban_block` runs with non-blank reason for an existing card
- **THEN** the service applies `blockCard`, persists via the single write helper, and tool content reports success

#### Scenario: Blank reason is rejected locally

- **WHEN** `kanban_block` runs with blank `reason`
- **THEN** the tool returns error content `Block reason is required` and makes no HTTP request

#### Scenario: Invalid blockType is rejected locally

- **WHEN** `kanban_block` runs with `blockType: 'other'`
- **THEN** the tool returns error content `Invalid block type` and makes no HTTP request

---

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

### Requirement: Required boardSlug on all plugin tools

Each of the thirteen tools (`kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_approve_review`, `kanban_reject_review`, `kanban_block`, `kanban_unblock`, `kanban_clarify`, `kanban_decompose`) MUST require a non-blank string `boardSlug` in its JSON Schema input in addition to that tool’s living fields. Missing or blank `boardSlug` MUST return error `{ content }` that names `boardSlug` and MUST NOT mutate the board and MUST NOT fall back to `default`. Apply tools MUST `POST /v1/apply` with top-level `boardSlug` plus the living command body. `kanban_show` MUST call `GET /v1/cards/:id?boardSlug=<slug>`. Unknown or archived slug MUST surface the service error content and MUST NOT mutate.

#### Scenario: Missing boardSlug rejected on create

- **WHEN** `kanban_create` runs without `boardSlug` or with blank `boardSlug`
- **THEN** the tool content names `boardSlug`, no apply is sent, and the catalog is unchanged

#### Scenario: Show passes boardSlug query

- **WHEN** `kanban_show` runs with `boardSlug: "ops"` and `cardId: "a"`
- **THEN** it calls `GET /v1/cards/a?boardSlug=ops`

#### Scenario: Apply tools pass top-level boardSlug

- **WHEN** `kanban_block` runs with `boardSlug: "ops"` and valid block fields
- **THEN** `POST /v1/apply` body includes `boardSlug: "ops"` and the `blockCard` command wire

#### Scenario: Clarify apply passes boardSlug

- **WHEN** `kanban_clarify` runs with `boardSlug: "ops"` and valid triage fields
- **THEN** `POST /v1/apply` body includes `boardSlug: "ops"` and `command: { type: 'specifyTriageCard', input: { … } }` with no `nowIso`

#### Scenario: Decompose apply passes boardSlug

- **WHEN** `kanban_decompose` runs with `boardSlug: "default"` in specify mode
- **THEN** `POST /v1/apply` body includes `boardSlug: "default"` and `command: { type: 'decomposeTriageCard', … }`

---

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

---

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

### Requirement: Show exposes schedule and dispatch failure count

`kanban_show` MUST include `Scheduled at: <scheduledAtIso>` when `scheduledAtIso` is set and MUST include `Dispatch failures: <n>` when `dispatchFailureCount` is set; both lines MUST be omitted when those keys are absent. When `blockRetryCount` is set, content MUST include `Block retry count: <n>` (informational). It MUST NOT invent lease or claim-TTL fields.

#### Scenario: Show includes schedule line when set

- **WHEN** `kanban_show` runs for a card with `scheduledAtIso: '2099-01-01T00:00:00.000Z'`
- **THEN** content includes `Scheduled at: 2099-01-01T00:00:00.000Z`

#### Scenario: Heartbeat remains lease signal without board field mutation

- **WHEN** `kanban_heartbeat` succeeds
- **THEN** board fields stay deep-equal, a `card.heartbeat` event is appended, and no dispatcher lease or reclaim occurs

#### Scenario: Show includes block retry count when set

- **WHEN** `kanban_show` runs for a card with `blockRetryCount: 2`
- **THEN** content includes `Block retry count: 2`

### Requirement: No new agent delete or bulk tools

This change MUST NOT add a dedicated agent tool for `deleteCard`, `deleteCards`, or for bulk multi-card operations. Humans use bulk UI for multi-select. Agents MAY still send `deleteCard` or `deleteCards` through the living generic apply/tool path that maps to `APPLY_TYPES`, but MUST NOT gain a bulk multi-id tool.

#### Scenario: Plugin tool inventory unchanged for delete

- **WHEN** the OpenCode plugin tool list is inspected after this change
- **THEN** there is no new dedicated bulk-apply agent tool and no new multi-id delete tool

### Requirement: kanban_attach tool

`kanban_attach` MUST accept JSON Schema input `{ boardSlug: string, cardId: string, name: string, contentBase64: string }` only, require non-blank `boardSlug.trim()`, and `POST /v1/attachments` with that body. On success, tool content MUST include the attachment id, name, absolute path, and byteLength. On failure (unset limit, over limit, invalid name/base64, missing card/board, discovery errors), content MUST be an error and the board MUST be unchanged.

#### Scenario: Attach succeeds through the service

- **WHEN** `kanban_attach` runs with valid boardSlug, cardId, name, contentBase64 and `maxAttachmentBytes` permits the decoded size
- **THEN** the service stores the file and metadata and tool content includes id, name, absolute path, and byteLength

#### Scenario: Attach failure does not mutate

- **WHEN** `kanban_attach` runs while `maxAttachmentBytes` is unset
- **THEN** tool content is an error naming the required setting and no board document write occurs

---

### Requirement: kanban_attachment_read tool

`kanban_attachment_read` MUST accept `{ boardSlug: string, cardId: string, attachmentId: string }`, require non-blank `boardSlug.trim()`, and `GET /v1/attachments/:attachmentId?boardSlug=&cardId=`. On success, tool content MUST include id, name, absolutePath, byteLength, and contentBase64. On 404 or discovery failure, content MUST be an error with no write.

#### Scenario: Read returns path and bytes

- **WHEN** `kanban_attachment_read` runs for an existing attachment on the named board/card
- **THEN** tool content includes id, name, absolutePath, byteLength, and contentBase64

#### Scenario: Missing attachment fails without write

- **WHEN** `kanban_attachment_read` runs for an unknown attachmentId
- **THEN** tool content is an error and no document write occurs

---

### Requirement: kanban_show lists attachments

After living show blocks, `kanban_show` MUST append one line per attachment in card array order:

`Attachment: <name> | <absolutePath> | <byteLength> | <id>`

When `attachments` is absent or empty, the attachment section MUST be omitted entirely (no header). Absolute paths MUST come from show JSON `absolutePath` fields.

#### Scenario: Show lists attachments in order

- **WHEN** `kanban_show` runs for a card with two attachments
- **THEN** content includes two `Attachment:` lines in array order with name, absolute path, byteLength, and id

#### Scenario: Show omits attachment section when none

- **WHEN** `kanban_show` runs for a card without attachments
- **THEN** content has no `Attachment:` line

### Requirement: Plugin create and show tenant fields

`kanban_create` MUST accept optional `tenant` and optional `parentIds`. Omitting `tenant` MUST mean inherit on create. Sending `null` or `""` MUST mean explicit empty (no inherit). A non-empty string MUST be forwarded verbatim. Optional `parentIds` MUST be forwarded as an array of strings when present. Living local checks for empty title / unknown column / empty `boardSlug` MUST still run before HTTP.

`kanban_show` success content MUST include `tenant` when the show JSON has the key and MUST omit it when absent.

#### Scenario: Create omits tenant to inherit

- **WHEN** `kanban_create` is called with `parentIds` and without a `tenant` field while a parent has `tenant: 'acme'`
- **THEN** apply omits `tenant`, and the created card stores `tenant: 'acme'`

#### Scenario: Show cites tenant when present

- **WHEN** `kanban_show` runs for a card with `tenant: 'acme'`
- **THEN** the tool success content includes that tenant label

#### Scenario: Explicit null tenant does not inherit

- **WHEN** a parent has `tenant: 'acme'` and `kanban_create` sends `tenant: null` with that parent in `parentIds`
- **THEN** the created card omits `tenant`

#### Scenario: Explicit empty string tenant does not inherit

- **WHEN** a parent has `tenant: 'acme'` and `kanban_create` sends `tenant: ""` with that parent in `parentIds`
- **THEN** the created card omits `tenant`

Living `kanban_show` field lists are extended with optional `tenant` when present on the card.

### Requirement: Plugin create and show runtime pin

`kanban_create` MUST accept optional `skills`, `model`, and `modelProvider` with the same rules as create-wire (absent → omit, no parent inherit; keyed replay ignores pin). `kanban_show` text MUST include `Skills: a, b` (comma-space joined in array order), `Model: …`, and `Model provider: …` when those fields are present on the card, and MUST omit those lines when absent.

#### Scenario: Show prints pin lines

- **WHEN** `kanban_show` runs for a card with `skills: ['a', 'b']`, `model: 'm'`, `modelProvider: 'p'`
- **THEN** the text includes `Skills: a, b`, `Model: m`, and `Model provider: p`

#### Scenario: Create forwards pin

- **WHEN** `kanban_create` is called with `skills: ['s1']` and `model: 'm1'`
- **THEN** the created card stores those fields

### Requirement: Plugin surfaces goal fields and domain gates

`kanban_show` MUST include goal lines when fields are present (`Goal: true`, move limit, status when set). `kanban_create` MUST accept optional `goal` / `goalMoveLimit`. There is no `kanban_update` tool; agents set goal fields via create wire or human/guest `updateCard`. `kanban_complete`, `kanban_request_review`, and moves into done/review MUST fail with `Goal judge match required` when the domain gate refuses. Plugin MUST NEVER call a model for judging.

#### Scenario: Show includes goal flag

- **WHEN** `kanban_show` runs on a card with `goal: true` and `goalMoveLimit: 2`
- **THEN** the text includes those goal facts

### Requirement: Plugin complete uses PR gate

Agent `kanban_complete` MUST apply through the same service `completeCard` path. When a card has no PR contract or bind, complete proceeds without invoking the PR gate. When a legacy stored contract or bind remains, the living gate applies; on HTTP 400 from a PR rejection, the tool result MUST surface the same reason string. Plugin create MUST NOT send `prCompletionContract` or `prBoundUrl`. Setting or editing a PR contract is rejected per `pr-completion-contract` (hidden/disabled until a real adapter).

#### Scenario: Plugin complete surfaces inaccessible reason

- **WHEN** an agent completes a contracted card against the unavailable port
- **THEN** the tool result includes `Pull request checks are inaccessible` and the card is not in `done`

#### Scenario: Complete without contract succeeds

- **WHEN** `kanban_complete` runs for a card with no PR fields
- **THEN** the living complete path runs without requiring a PR adapter success

---

### Requirement: Show surfaces PR fields when set

`GET /v1/cards/:id` MUST include `prCompletionContract` and `prBoundUrl` only when set on the card. `kanban_show` content MUST include a line `PR completion contract: <value>` when the contract is set and a line `PR bound URL: <value>` when the bind is set, and MUST omit those lines when the corresponding field is absent. The guest UI MUST NOT offer controls to set a new contract while the production adapter is unavailable (see `pr-completion-contract`).

#### Scenario: Show JSON omits unset PR keys

- **WHEN** a card has no PR fields and `GET /v1/cards/:id` runs
- **THEN** the JSON omits `prCompletionContract` and `prBoundUrl`

#### Scenario: Show JSON includes bind when set

- **WHEN** a card has `prBoundUrl` and `GET /v1/cards/:id` runs
- **THEN** the JSON includes that `prBoundUrl` value

#### Scenario: kanban_show prints contract line

- **WHEN** `kanban_show` runs for a card with `prCompletionContract: 'acme/app'`
- **THEN** the tool content includes `PR completion contract: acme/app`

#### Scenario: Show lists existing contract text when present

- **WHEN** a card already has `prCompletionContract` set from before this change
- **THEN** `kanban_show` includes that contract text

---

### Requirement: kanban_show lists direct children as an index

After the living parents block (and before optional pin/goal/attachment lines that already follow living field order), when show JSON includes a non-empty `children` array, `kanban_show` MUST print a `Children:` section listing each child as `"<title>" (<id>) [<columnId>]` on its own line in array order. The tool content MUST NOT paste child `workReport`, `completionSummary`, or comment bodies into that section. When `children` is absent or empty, the Children section MUST be omitted. Showing a child card MUST still print that child's own `Work report:` / `Completion summary:` / comments per living rules so a parent agent can fetch results one card at a time.

#### Scenario: Show parent prints children index without reports

- **WHEN** `kanban_show` runs for a parent whose show JSON has two children, each with a `workReport` on the child cards themselves
- **THEN** content includes a `Children:` section with both id/title/columnId lines and does not include those children's workReport texts in that section

#### Scenario: Show child still prints its work report

- **WHEN** `kanban_show` runs for a `done` child with `workReport: 'built it'`
- **THEN** content includes `Work report: built it`

### Requirement: Tool descriptions name terminal outcomes

Plugin tool descriptions for `kanban_complete`, `kanban_request_review`, `kanban_block`, and `kanban_heartbeat` MUST state when to use each tool, including that heartbeat is optional progress signaling with optional `note`, not a lease requirement.

#### Scenario: Heartbeat description mentions optional note

- **WHEN** tool discovery lists `kanban_heartbeat`
- **THEN** the description mentions an optional note and does not require heartbeat for claim retention

### Requirement: kanban_list discovery and card read

`kanban_list` description MUST start with the domain export `ORCHESTRATOR_PROTOCOL`. Omitted `boardSlug` MUST `GET /v1/boards` and MUST NOT send `default` or any other slug. Content MUST include each board’s `slug`, `name`, and `archived` flag. A present `boardSlug` whose trim is empty MUST return `boardSlug is required` and MUST NOT GET. A non-blank slug MUST `GET /v1/boards/<slug>/cards` and content MUST include every task’s `id`, `title`, and `columnId`, plus `priority` and `assigneeProjectId` when those keys are set. The tool MUST NOT filter by `assigneeSessionId`. List and show MUST be allowed for any caller that can reach the service.

#### Scenario: Omitted slug lists boards and does not pick default

- **WHEN** `kanban_list` runs without `boardSlug` and the catalog has boards `alpha` and `default`
- **THEN** content includes both slugs and the request URL is `/v1/boards` with no query slug

#### Scenario: Blank slug is an error

- **WHEN** `kanban_list` runs with `boardSlug` `   `
- **THEN** content is `boardSlug is required` and no GET is sent

#### Scenario: Slug lists every card

- **WHEN** `kanban_list` runs with a board that has a `ready` card assigned to another session and a `todo` card
- **THEN** content includes both card ids and column ids

### Requirement: kanban_projects reads the catalog

`kanban_projects` MUST `GET /v1/projects` and MUST NOT require `boardSlug`. On `200` the content MUST include each project `id` and `name`. On `503` the content MUST be the response `error` string. The tool MUST NOT substitute a project id.

#### Scenario: Projects tool shows published ids

- **WHEN** the catalog has project `p1` named `App` and `kanban_projects` runs
- **THEN** content includes `p1` and `App`

#### Scenario: Unavailable catalog is the error string

- **WHEN** the catalog was never published and `kanban_projects` runs
- **THEN** content is `Project catalog is unavailable`

### Requirement: kanban_create_graph tool

`kanban_create_graph` MUST require `boardSlug` and `nodes` (non-empty array). Each node MUST include string `tempId`, string `title`, and string `columnId`. Optional per node: `description` (string), `priority` (number, string, or null), `assigneeProjectId` (string or null), `parentTempIds` (array of strings). Optional `idempotencyKey` follows the same trim and non-string rules as `kanban_create`. The plugin MUST `POST /v1/apply` `{ type: 'createCardGraph', input: { nodes, idempotencyKey? } }` and MUST NOT send `agentPlacement` (the command is always agent policy). Success content MUST list every returned `graphCards` entry as `tempId` and `cardId`. A wire-invalid node MUST return `Invalid apply wire` and MUST NOT POST.

#### Scenario: Graph tool returns the layout

- **WHEN** `kanban_create_graph` creates three nodes with key `graph-k`
- **THEN** content includes each `tempId` and `cardId` from `graphCards`

#### Scenario: Graph replay content is the stored layout

- **WHEN** the same key is sent again with a different node title
- **THEN** content includes the original temp ids and card ids and the board card count is unchanged

### Requirement: kanban_edit tool

`kanban_edit` MUST require `boardSlug` and `cardId`. It MUST accept optional `title`, `description`, `priority` (number, string, or null), and `assigneeProjectId` (string or null). If none of those four keys is present it MUST return `Edit field is required` and MUST NOT POST. It MUST `POST /v1/apply` `{ type: 'editCardFields', input: { id: cardId, ...forwarded keys } }` with no guest `nowIso`. Success content MUST include the card id.

#### Scenario: Edit forwards description only

- **WHEN** `kanban_edit` runs with `description` `Updated` and omits title, priority, and project
- **THEN** apply input has `id` and `description` and no `title`, and content includes the card id

#### Scenario: Edit with no field is rejected locally

- **WHEN** `kanban_edit` runs with only `boardSlug` and `cardId`
- **THEN** content is `Edit field is required` and no POST is sent

### Requirement: kanban_link and kanban_unlink tools

`kanban_link` and `kanban_unlink` MUST require `boardSlug`, `childId`, and `parentId`, all non-blank strings. They MUST apply `linkCardParent` and `unlinkCardParent`. Link and unlink MUST NOT change the child column based on parent openness.

#### Scenario: Link posts linkCardParent

- **WHEN** `kanban_link` runs with non-blank `childId` and `parentId`
- **THEN** the apply type is `linkCardParent` with those ids

### Requirement: Show includes priority and project

`kanban_show` content and `GET /v1/cards/:id` JSON MUST include `Priority: <decimal>` and JSON `priority` when the card has `priority`, and `Project: <assigneeProjectId>` and JSON `assigneeProjectId` when that key is set. Both MUST be omitted when absent and MUST NOT be JSON `null`. Show MUST NOT refuse a card because `assigneeSessionId` belongs to another session. Existing show lines for description, comments, parents, work report, attachments, and run attempts stay.

#### Scenario: Show prints priority and project when set

- **WHEN** `kanban_show` runs for a card with `priority` `3` and `assigneeProjectId` `p1`
- **THEN** content includes `Priority: 3` and `Project: p1`

#### Scenario: Show of another session's card succeeds

- **WHEN** `kanban_show` runs for a `running` card whose `assigneeSessionId` is not the caller
- **THEN** the tool returns the card content and does not error about the session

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

### Requirement: Agent create records the caller as origin

`kanban_create` and `kanban_create_graph` MUST keep sending top-level `callerSessionId` from the execute context and MUST NOT add an origin argument. When apply carries a non-blank `callerSessionId`, the service MUST pass that string into the create command as `originSessionId`. The command JSON MUST NOT be able to name a different origin. A created card whose parents are not already in an origin tree MUST become a subscription root for that session, and every card created in that call MUST store the same `originSessionId`. A created card whose parents already share one `originSessionId` MUST keep that id and MUST NOT open a new subscription for the caller. Parents that carry two different origin session ids MUST make the command throw `Origin sessions differ` with no write. Apply with no `callerSessionId` MUST leave origin unset unless the new card hangs under an existing origin tree, in which case it inherits that tree.

#### Scenario: Orchestrator create subscribes the caller

- **WHEN** `kanban_create` runs with `sessionID` `origin-1` and no parents
- **THEN** the new card stores `originSessionId` `origin-1` and the board has one subscription `{ originSessionId: 'origin-1', rootCardId: <that card> }`

#### Scenario: Graph root and children share one subscription

- **WHEN** `kanban_create_graph` runs with `sessionID` `origin-1` and two nodes where the second parents the first
- **THEN** both cards store `originSessionId` `origin-1`, and only the parentless node is a subscription root

#### Scenario: Child create keeps the customer origin

- **WHEN** a worker session `worker-9` creates a card whose parent already has `originSessionId` `origin-1`
- **THEN** the child stores `originSessionId` `origin-1` and no subscription row is added for `worker-9`

#### Scenario: Mixed parent origins are refused

- **WHEN** create names two parents whose origin session ids differ
- **THEN** the error is `Origin sessions differ` and the board is unchanged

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

