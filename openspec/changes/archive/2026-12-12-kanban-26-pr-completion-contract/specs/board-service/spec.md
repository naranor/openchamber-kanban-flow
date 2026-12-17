## ADDED Requirements

### Requirement: Required PR checks port on service options

`createServiceApp` options MUST require `prCompletionChecks: PrCompletionChecksPort`. The service MUST NOT invent an in-app fallback port. Production entry MUST pass the unavailable adapter. The service MUST NOT declare `sourceControl` or call forge outbound.

#### Scenario: Options require the port

- **WHEN** service app options are typed for construction
- **THEN** `prCompletionChecks` is a required field

---

### Requirement: PR completion gate on done applies

When `command.type` is `completeCard`, or `moveCard` with `columnId: 'done'`, and the target card has `prCompletionContract` and/or `prBoundUrl`, the service MUST await `prCompletionChecks.readRequiredChecks` after domain eligibility prechecks and before the done-mutating write. Cards with neither field MUST skip the port. On green, the service MUST perform one document write that applies the done transition and sets `prBoundUrl` only when previously unset. On rejected or inaccessible, the service MUST write the rejection journal, emit `kanban-flow.board-changed` once, and return HTTP 400 with `{ error: reason }`.

#### Scenario: Local work skips port

- **WHEN** `completeCard` runs for a card with no PR fields
- **THEN** the checks port is not called and completion proceeds under existing rules

#### Scenario: Green complete writes once

- **WHEN** the port returns green for a contracted card
- **THEN** exactly one document write and one emit occur and the card is in `done`

#### Scenario: Inaccessible returns 400 after journal write

- **WHEN** the port returns inaccessible
- **THEN** events include `card.pr_completion_rejected`, the card column is unchanged, and the HTTP status is 400 with the inaccessible reason

---

### Requirement: PR-reject carve-out from no-write-on-400

This requirement supersedes the living clause «Rejected applies and idempotent decompose no-ops MUST NOT write and MUST NOT emit» in `Document routes, migrate, apply mutex, and emit` for one path only: when the PR completion gate records `card.pr_completion_rejected`, the service MUST write, MUST emit once, then MUST return HTTP 400. All other rejected applies and idempotent decompose no-ops MUST still MUST NOT write and MUST NOT emit.

#### Scenario: Ordinary domain reject still no write

- **WHEN** `completeCard` fails because the summary is blank
- **THEN** the document is unchanged and no emit occurs

#### Scenario: PR reject writes journal then 400

- **WHEN** the checks port rejects a contracted complete
- **THEN** a rejection event is persisted, emit occurs once, and the response status is 400

---

### Requirement: Show JSON includes PR fields when set

`GET /v1/cards/:id` show JSON MUST include `prCompletionContract` and `prBoundUrl` only when present on the card and MUST omit them when absent. Parent entries MUST NOT include PR fields.

#### Scenario: Show JSON includes contract

- **WHEN** a card has `prCompletionContract: 'acme/app'` and `GET /v1/cards/:id` runs
- **THEN** 200 JSON includes that `prCompletionContract` and omits `prBoundUrl` when unset

---

### Requirement: updateCard wire spreads PR contract

Authorized `updateCard` apply wire MUST accept optional `prCompletionContract` as `string | null` and MUST spread it into domain input. Presence of `prBoundUrl` on `updateCard` or of either PR key on `createCard` MUST return HTTP 400 `Invalid apply wire` with no write.

#### Scenario: updateCard accepts null contract

- **WHEN** `updateCard` is posted with `prCompletionContract: null`
- **THEN** the apply is structurally valid for that field and clears contract and bind when the card had them

#### Scenario: updateCard rejects prBoundUrl key

- **WHEN** `updateCard` includes `prBoundUrl`
- **THEN** the response is HTTP 400 with `Invalid apply wire`
