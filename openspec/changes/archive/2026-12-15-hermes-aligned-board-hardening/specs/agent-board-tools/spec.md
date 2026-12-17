## MODIFIED Requirements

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

### Requirement: Plugin complete uses PR gate

Agent `kanban_complete` MUST apply through the same service `completeCard` path. When a card has no PR contract or bind, complete proceeds without invoking the PR gate. When a legacy stored contract or bind remains, the living gate applies; on HTTP 400 from a PR rejection, the tool result MUST surface the same reason string. Plugin create MUST NOT send `prCompletionContract` or `prBoundUrl`. Setting or editing a PR contract is rejected per `pr-completion-contract` (hidden/disabled until a real adapter).

#### Scenario: Plugin complete surfaces inaccessible reason

- **WHEN** an agent completes a contracted card against the unavailable port
- **THEN** the tool result includes `Pull request checks are inaccessible` and the card is not in `done`

#### Scenario: Complete without contract succeeds

- **WHEN** `kanban_complete` runs for a card with no PR fields
- **THEN** the living complete path runs without requiring a PR adapter success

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

## ADDED Requirements

### Requirement: Tool descriptions name terminal outcomes

Plugin tool descriptions for `kanban_complete`, `kanban_request_review`, `kanban_block`, and `kanban_heartbeat` MUST state when to use each tool, including that heartbeat is optional progress signaling with optional `note`, not a lease requirement.

#### Scenario: Heartbeat description mentions optional note

- **WHEN** tool discovery lists `kanban_heartbeat`
- **THEN** the description mentions an optional note and does not require heartbeat for claim retention