# agent-board-tools Specification

## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these ten tool ids: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, and `kanban_unblock`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, or token.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the ten locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

---

### Requirement: kanban_show tool

`kanban_show` MUST accept `{ cardId: string }`, call `GET /v1/cards/:id`, and on 404 return error content with no write. On 200 it MUST format content from show JSON including `{ id, title, description, status, comments, parents }` where `comments` is `[]` when none; each parent is `{ id, title, columnId, completionSummary?, lastCompletedRun? }` with `completionSummary` included only when that key is set on the parent and the parent `columnId` is `done` or `archived`, and `lastCompletedRun?: { summary?: string, handoff?: CompletionHandoff }` using the same last-completed-attempt rule as session start (any parent column) or `completionSummary`-fallback (done/archived only) — omit when neither applies; handoff text MUST appear only inside run-attempt and `lastCompletedRun` structures, never as a top-level card `handoff` field. After the status/comments/parents block it MUST include, only when set on the requested card and never as `null`: `Review summary: <verbatim>`, `Review return reason: <verbatim>`, then optional `Block type: <blockType>`, `Block reason: <verbatim>`, `Block retry count: <n>`, and `Blocked from review: true` (omit each key when absent). After review and block lines it MUST format `runAttempts` oldest→newest (outcome, times, summary, handoff JSON when present) when set on the card (omit the run-attempt block when absent).

#### Scenario: Show returns locked fields including parent completion texts

- **WHEN** `kanban_show` runs for a card whose parents include a `done` card with `completionSummary` and a `todo` parent without one
- **THEN** content includes title, description, status, comments, both parents’ id/title/columnId, and `completionSummary` only for the done parent

#### Scenario: Show orders review then block then run attempts

- **WHEN** `kanban_show` runs for a card with `reviewSummary`, `blockReason`, `blockRetryCount`, and two closed attempts
- **THEN** review lines appear before block lines and run-attempt formatting appears after block lines

#### Scenario: Show returns runAttempts and parent lastCompletedRun

- **WHEN** `kanban_show` runs for a card with two closed attempts and a parent with a last `completed` attempt carrying handoff
- **THEN** content lists attempts in order after block fields and each parent's `lastCompletedRun` after the parents block with pretty-printed handoff when set

#### Scenario: Unknown cardId fails without writing

- **WHEN** `kanban_show` runs for a missing card id
- **THEN** the tool returns error content and no document write occurs

---

### Requirement: kanban_move tool column gate

`kanban_move` MUST accept `{ cardId, columnId }`. When `columnId` is `done`, the plugin MUST reject with error content that names `kanban_complete` and MUST NOT call apply. When `columnId` is `blocked`, the plugin MUST reject with error content that names `kanban_block` and MUST NOT call apply. When the card’s current column is `blocked` (for any target `columnId`), the plugin MUST reject with error content that names `kanban_unblock` and MUST NOT call apply. When `columnId` is `archived`, the plugin MUST reject with error content stating that archived moves are not available via this tool and MUST name human UI parity, and MUST NOT call apply (MUST NOT defer to a future slice). When `columnId` is `review`, it MUST reject with error content naming `kanban_request_review` and MUST NOT call apply. Other `ColumnId` values MUST `POST /v1/apply` `{ type: 'moveCard', input: { id: cardId, columnId } }` subject to domain rules (including the open-parent gate for `review`). This gate MUST NOT be applied on raw human `POST /v1/apply` `moveCard`.

#### Scenario: Move to done is rejected naming kanban_complete

- **WHEN** `kanban_move` targets `done`
- **THEN** the tool error content names `kanban_complete` and no apply request is sent

#### Scenario: Move to blocked or archived points to slice 14

- **WHEN** `kanban_move` targets `blocked` from a non-blocked column, targets `archived`, or runs for a card already in `blocked` targeting any column
- **THEN** `blocked` names `kanban_block`, a blocked source names `kanban_unblock`, `archived` states the move is not available via this tool, and no apply request is sent

#### Scenario: Move to blocked names kanban_block

- **WHEN** `kanban_move` targets `blocked` from a non-blocked source column
- **THEN** the tool error content names `kanban_block` and no apply request is sent

#### Scenario: Move while source is blocked names kanban_unblock

- **WHEN** `kanban_move` runs for a card in `blocked` targeting `ready`
- **THEN** the tool error content names `kanban_unblock` and no apply request is sent

#### Scenario: Move to archived is permanently rejected

- **WHEN** `kanban_move` targets `archived`
- **THEN** the tool error content states the move is not available via this tool and no apply request is sent

#### Scenario: Agent move to review is rejected

- **WHEN** `kanban_move` targets `review`
- **THEN** it names `kanban_request_review` and sends no apply request

#### Scenario: Move to an allowed column applies moveCard

- **WHEN** `kanban_move` targets `todo` for an existing card not in `blocked`
- **THEN** the service applies `moveCard` and persists the status change

---

### Requirement: kanban_complete tool

`kanban_complete` MUST accept `{ cardId: string, summary: string, handoff?: CompletionHandoff }`. Before discovery or HTTP it MUST reject non-blank checks: `summary.trim() === ''` → error content `Completion summary is required`; when `handoff` key is present and value is not a plain object → local error content `Completion handoff must be an object` with no HTTP call. For valid input it MUST `POST /v1/apply` `{ type: 'completeCard', input: { id: cardId, summary, ...(handoff included only when key present) } }` with no `nowIso`. Domain MUST move the card to `done`, set `completionSummary` to the verbatim `summary` string (trim used only for the emptiness check), omit all block memory fields on success per `block-unblock`, run the locked complete/re-complete attempt algorithm in `run-history` (close-open / patch-last-completed without `card.run_ended` / append-closed with `card.run_ended`), enforce the Done open-parent gate with exact message `Cannot move card to Done while direct parents are open: …`, emit `card.completed` then `card.run_ended` only when the algorithm closes or appends a completed attempt, then primary `card.moved` then cascaded `card.moved` (`cascade: true`) in `moveCard` child order, and apply the same child `todo↔ready` cascades as `moveCard` to `done`. Empty object `{}` on wire MUST be stored on the attempt when sent.

The plugin MUST register exactly ten tool ids; `APPLY_TYPES` count MUST be eighteen at the service.

#### Scenario: Complete requires summary and moves to done with cascades

- **WHEN** `kanban_complete` runs with a non-blank summary on a card whose close promotes a child `todo`→`ready`
- **THEN** the card is `done` with `completionSummary` set, events begin `[card.completed, card.run_ended, card.moved, …cascaded card.moved]` when an open attempt or appended closed row closes, child cascade matches `moveCard` to `done`

#### Scenario: Complete with optional handoff object

- **WHEN** `kanban_complete` runs with non-blank summary and `handoff: { howVerified: "ci" }` on a running card with an open attempt
- **THEN** apply succeeds, the closed attempt carries handoff, and tool content reports success

#### Scenario: Complete from blocked clears block memory

- **WHEN** `kanban_complete` runs on a card in `blocked` with block fields set
- **THEN** apply succeeds and the done card omits all block memory keys

#### Scenario: Blank summary is rejected

- **WHEN** `kanban_complete` runs with blank summary
- **THEN** the error is `Completion summary is required` (via tool content) and the board is unchanged without HTTP

#### Scenario: Non-object handoff is rejected locally

- **WHEN** `kanban_complete` runs with `handoff: "x"`
- **THEN** tool content is `Completion handoff must be an object` and no HTTP request is sent

#### Scenario: Open parents block complete with Done move wording

- **WHEN** `kanban_complete` runs while a direct parent is open
- **THEN** the error matches `Cannot move card to Done while direct parents are open: …` and the board is unchanged

#### Scenario: Re-complete replaces completionSummary

- **WHEN** card `a` is already `done` with `completionSummary` `'Old'`, a closed `completed` attempt, and `kanban_complete` runs with summary `'New'` omitting `handoff`
- **THEN** the card stays `done` with `completionSummary` `'New'`, events are `[card.completed, card.moved, …cascades]` with no `card.run_ended`, and the last `completed` attempt summary becomes `'New'` with `handoff` omitted on that attempt

## ADDED Requirements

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

`kanban_unblock` MUST accept `{ cardId: string }` only and MUST `POST /v1/apply` `{ type: 'unblockCard', input: { id: cardId } }` with no `nowIso`. Domain errors such as `Card must be in Blocked to unblock` MUST surface as tool error content without mutating the board on failure.

#### Scenario: Unblock applies unblockCard wire

- **WHEN** `kanban_unblock` runs for a card in `blocked`
- **THEN** the service applies `unblockCard` and tool content reports success

#### Scenario: Unblock on non-blocked card surfaces domain error

- **WHEN** `kanban_unblock` runs for a card in `ready`
- **THEN** tool content includes `Card must be in Blocked to unblock` and no successful apply occurs