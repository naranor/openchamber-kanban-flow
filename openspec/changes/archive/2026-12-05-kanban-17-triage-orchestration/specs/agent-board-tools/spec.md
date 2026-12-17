## MODIFIED Requirements

### Requirement: OpenCode plugin tools and discovery

The package MUST ship `contributes.opencodePlugin: "plugin"` with `plugin/package.json` satisfying SDK folder-entry rules and a built self-contained `plugin/index.js` that default-exports `{ id: 'kanban-flow', setup }` and registers exactly these twelve tool ids: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`, `kanban_clarify`, and `kanban_decompose`. The built entry MUST contain no package imports. Each tool MUST answer `{ content: string }`. The plugin and service MUST NEVER call a model or import `src/host/generate.ts`.

Plugin discovery MUST require `process.env.OPENCHAMBER_SERVICE_DATA_DIR`, read `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ port: number, token: string }`, and call `http://127.0.0.1:<port>/…` with `Authorization: Bearer <token>`. Missing `OPENCHAMBER_SERVICE_DATA_DIR` MUST produce tool content that names that env var and MUST NOT mutate the board. Missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer responses MUST produce tool error content and MUST NOT mutate the board. The plugin MUST NOT invent a default URL, port, or token.

#### Scenario: Tool ids and self-contained plugin entry

- **WHEN** the built plugin and package manifest are inspected
- **THEN** the default export id is `kanban-flow`, the twelve locked tool ids are registered, and the bundle has no package import statements

#### Scenario: Discovery failures leave the board unchanged

- **WHEN** a tool runs without `OPENCHAMBER_SERVICE_DATA_DIR`, or with missing/invalid `listen.json`, or against an unreachable service / invalid token
- **THEN** the tool returns error `{ content }` (naming `OPENCHAMBER_SERVICE_DATA_DIR` when that env is missing) and no board document write occurs

---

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

### Requirement: kanban_complete tool

`kanban_complete` MUST accept `{ cardId: string, summary: string, handoff?: CompletionHandoff }`. Before discovery or HTTP it MUST reject non-blank checks: `summary.trim() === ''` → error content `Completion summary is required`; when `handoff` key is present and value is not a plain object → local error content `Completion handoff must be an object` with no HTTP call. For valid input it MUST `POST /v1/apply` `{ type: 'completeCard', input: { id: cardId, summary, ...(handoff included only when key present) } }` with no `nowIso`. Domain MUST move the card to `done`, set `completionSummary` to the verbatim `summary` string (trim used only for the emptiness check), omit all block memory fields on success per `block-unblock`, run the locked complete/re-complete attempt algorithm in `run-history` (close-open / patch-last-completed without `card.run_ended` / append-closed with `card.run_ended`), enforce the Done open-parent gate with exact message `Cannot move card to Done while direct parents are open: …`, emit `card.completed` then `card.run_ended` only when the algorithm closes or appends a completed attempt, then primary `card.moved` then cascaded `card.moved` (`cascade: true`) in `moveCard` child order, and apply the same child `todo↔ready` cascades as `moveCard` to `done`. Empty object `{}` on wire MUST be stored on the attempt when sent.

The plugin MUST register exactly twelve tool ids; `APPLY_TYPES` count MUST be twenty-five at the service.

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

---

### Requirement: Required boardSlug on all plugin tools

Each of the twelve tools (`kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`, `kanban_clarify`, `kanban_decompose`) MUST require a non-blank string `boardSlug` in its JSON Schema input in addition to that tool’s living fields. Missing or blank `boardSlug` MUST return error `{ content }` that names `boardSlug` and MUST NOT mutate the board and MUST NOT fall back to `default`. Apply tools MUST `POST /v1/apply` with top-level `boardSlug` plus the living command body. `kanban_show` MUST call `GET /v1/cards/:id?boardSlug=<slug>`. Unknown or archived slug MUST surface the service error content and MUST NOT mutate.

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

## ADDED Requirements

### Requirement: kanban_clarify tool

`kanban_clarify` MUST accept JSON Schema input `{ boardSlug: string, cardId: string, title: string, description: string }` only (`description` MAY be empty or whitespace-only; only `title` MUST be non-blank after trim). It MUST reject blank `boardSlug.trim()` or blank `title.trim()` with error content and no board change. On success it MUST `POST /v1/apply` with `{ boardSlug, command: { type: 'specifyTriageCard', input: { cardId, title, description } } }` (no `nowIso`) and return success content. The target card MUST be in `triage` at apply time or the service error surfaces as tool error content.

#### Scenario: Clarify applies specifyTriageCard wire

- **WHEN** `kanban_clarify` runs with non-blank `boardSlug`, `cardId`, `title`, and `description` for a triage card
- **THEN** the service expands and chains `updateCard`, `moveCard` to `todo`, and `recordTriageSpecified` in one write, and tool content reports success

#### Scenario: Blank title is rejected locally

- **WHEN** `kanban_clarify` runs with blank `title`
- **THEN** the tool returns error content and no HTTP apply is sent

---

### Requirement: kanban_decompose tool

`kanban_decompose` MUST accept `{ boardSlug: string, cardId: string }` and **exactly one** of: (a) non-blank `title` and `description` strings → service wire `decomposeTriageCard` with `kind: 'specify'`, or (b) non-empty `children` array and non-empty `links` array (plus optional `parent` object) → wire `kind: 'decompose'` with `assigneeProjectId` on children when set. Supplying neither mode, or both modes, MUST return tool error content with no apply. Child entries MUST use `{ title, description?, assigneeProjectId? }`; links MUST use `{ childIndex, parentCardId?, parentChildIndex? }` per service validation. On successful apply, tool content MUST surface service response field `notice` verbatim when present (including `triage_children_already_created` on idempotent no-op). The plugin MUST NOT call `host.generate`.

#### Scenario: Decompose specify mode posts kind specify

- **WHEN** `kanban_decompose` runs with `title` and `description` only (no `children`)
- **THEN** `POST /v1/apply` sends `decomposeTriageCard` with `kind: 'specify'` and the same expand as `specifyTriageCard`

#### Scenario: Decompose graph mode posts kind decompose

- **WHEN** `kanban_decompose` runs with one child, one link `parentCardId` equal to `cardId`, and no `title`/`description` pair
- **THEN** apply creates the child, links parent, sets marker, moves parent to `todo`, and appends `card.triage_decomposed`

#### Scenario: XOR violation rejects without HTTP

- **WHEN** `kanban_decompose` runs with both `title`+`description` and non-empty `children`
- **THEN** tool error content is returned and no apply request is sent

#### Scenario: Idempotent notice surfaces in tool content

- **WHEN** `kanban_decompose` graph mode runs for a card that already has `triageDecomposedChildIds`
- **THEN** HTTP 200 includes `notice: 'triage_children_already_created'`, no emit occurs, and tool content includes that notice