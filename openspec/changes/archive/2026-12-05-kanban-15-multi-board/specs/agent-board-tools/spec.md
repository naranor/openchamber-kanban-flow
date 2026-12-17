## ADDED Requirements

### Requirement: Required boardSlug on all plugin tools

Each of the ten tools (`kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`) MUST require a non-blank string `boardSlug` in its JSON Schema input in addition to that tool’s living fields. Missing or blank `boardSlug` MUST return error `{ content }` that names `boardSlug` and MUST NOT mutate the board and MUST NOT fall back to `default`. Apply tools MUST `POST /v1/apply` with top-level `boardSlug` plus the living command body. `kanban_show` MUST call `GET /v1/cards/:id?boardSlug=<slug>`. Unknown or archived slug MUST surface the service error content and MUST NOT mutate.

#### Scenario: Missing boardSlug rejected on create

- **WHEN** `kanban_create` runs without `boardSlug` or with blank `boardSlug`
- **THEN** the tool content names `boardSlug`, no apply is sent, and the catalog is unchanged

#### Scenario: Show passes boardSlug query

- **WHEN** `kanban_show` runs with `boardSlug: "ops"` and `cardId: "a"`
- **THEN** it calls `GET /v1/cards/a?boardSlug=ops`

#### Scenario: Apply tools pass top-level boardSlug

- **WHEN** `kanban_block` runs with `boardSlug: "ops"` and valid block fields
- **THEN** `POST /v1/apply` body includes `boardSlug: "ops"` and the `blockCard` command wire

---

## MODIFIED Requirements

### Requirement: kanban_create tool

`kanban_create` MUST accept JSON Schema input `{ boardSlug: string, title: string, columnId: string }` only (no `id`, description, priority, or assignee). It MUST reject blank `boardSlug.trim()`, blank `title.trim()`, and unknown `columnId` with error content and no board change. On success it MUST `POST /v1/apply` with body `{ boardSlug, command: { type: 'createCard', input: { title, columnId } } }` (service injects `id` and `nowIso`) and return content naming the created card id. Any of the eight `ColumnId` values MUST be allowed.

#### Scenario: Create card through the service

- **WHEN** `kanban_create` runs with non-blank `boardSlug`, non-blank title, and a valid `columnId`
- **THEN** the service apply path creates the card on that board, persists via the single write helper, and the tool content includes the new card id

#### Scenario: Blank title or unknown column is rejected

- **WHEN** `kanban_create` runs with blank title or an unknown `columnId` (and a non-blank `boardSlug`)
- **THEN** the tool returns error content and the board document is unchanged

---

### Requirement: kanban_show tool

`kanban_show` MUST accept `{ boardSlug: string, cardId: string }`, call `GET /v1/cards/:id?boardSlug=<boardSlug>`, and on 404 return error content with no write. On 200 it MUST format content from show JSON including `{ id, title, description, status, comments, parents }` where `comments` is `[]` when none; each parent is `{ id, title, columnId, completionSummary?, lastCompletedRun? }` with `completionSummary` included only when that key is set on the parent and the parent `columnId` is `done` or `archived`, and `lastCompletedRun?: { summary?: string, handoff?: CompletionHandoff }` using the same last-completed-attempt rule as session start (any parent column) or `completionSummary`-fallback (done/archived only) — omit when neither applies; handoff text MUST appear only inside run-attempt and `lastCompletedRun` structures, never as a top-level card `handoff` field. After the status/comments/parents block it MUST include, only when set on the requested card and never as `null`: `Review summary: <verbatim>`, `Review return reason: <verbatim>`, then optional `Block type: <blockType>`, `Block reason: <verbatim>`, `Block retry count: <n>`, and `Blocked from review: true` (omit each key when absent). After review and block lines it MUST format `runAttempts` oldest→newest (outcome, times, summary, handoff JSON when present) when set on the card (omit the run-attempt block when absent).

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

- **WHEN** `kanban_show` runs for a missing card id on a valid boardSlug
- **THEN** the tool returns error content and no document write occurs
