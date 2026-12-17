## ADDED Requirements

### Requirement: Plugin complete uses PR gate

Agent `kanban_complete` MUST apply through the same service `completeCard` path and therefore MUST hit the PR completion gate when contract or bind is set. On HTTP 400 from a PR rejection, the tool result MUST surface the same reason string. Plugin create MUST NOT send `prCompletionContract` or `prBoundUrl`.

#### Scenario: Plugin complete surfaces inaccessible reason

- **WHEN** an agent completes a contracted card against the unavailable port
- **THEN** the tool result includes `Pull request checks are inaccessible` and the card is not in `done`

---

### Requirement: Show surfaces PR fields when set

`GET /v1/cards/:id` MUST include `prCompletionContract` and `prBoundUrl` only when set on the card. `kanban_show` content MUST include a line `PR completion contract: <value>` when the contract is set and a line `PR bound URL: <value>` when the bind is set, and MUST omit those lines when the corresponding field is absent.

#### Scenario: Show JSON omits unset PR keys

- **WHEN** a card has no PR fields and `GET /v1/cards/:id` runs
- **THEN** the JSON omits `prCompletionContract` and `prBoundUrl`

#### Scenario: Show JSON includes bind when set

- **WHEN** a card has `prBoundUrl` and `GET /v1/cards/:id` runs
- **THEN** the JSON includes that `prBoundUrl` value

#### Scenario: kanban_show prints contract line

- **WHEN** `kanban_show` runs for a card with `prCompletionContract: 'acme/app'`
- **THEN** the tool content includes `PR completion contract: acme/app`
