## MODIFIED Requirements

### Requirement: kanban_create tool

`kanban_create` MUST accept JSON Schema input `{ boardSlug: string, title: string, columnId: string, idempotencyKey?: string }` (no `id`, description, priority, or assignee). It MUST reject blank `boardSlug.trim()`, blank `title.trim()`, and unknown `columnId` with error content and no board change. If `idempotencyKey` is present and `typeof` is not `'string'`, the tool MUST return error content naming `Invalid apply wire` and MUST NOT POST. When `idempotencyKey` is missing, `null`, or a string blank after trim, the tool MUST omit the field from apply input. When it is a non-blank string after trim, the tool MUST forward the trimmed string. On success it MUST `POST /v1/apply` with body `{ boardSlug, command: { type: 'createCard', input: { title, columnId } } }` plus `idempotencyKey` in `input` only when forwarded, (service injects `id` and `nowIso` on actual creates) and return content that includes the response top-level `cardId` (new or existing). Any of the eight `ColumnId` values MUST be allowed. A replay success content MUST include that `cardId` and MUST NOT consist solely of a `notice` string.

#### Scenario: Create card through the service

- **WHEN** `kanban_create` runs with non-blank `boardSlug`, non-blank title, and a valid `columnId`
- **THEN** the service apply path creates the card on that board, persists via the single write helper, and the tool content includes the new card id from `cardId`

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
