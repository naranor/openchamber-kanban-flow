## ADDED Requirements

### Requirement: Persist PR completion fields

Board document serialize and parse MUST round-trip omit-when-unset `prCompletionContract` and `prBoundUrl` on tasks. Malformed types for those keys MUST fail validation with the existing board validation style. Parse MUST preserve `tenant`, `skills`, `model`, `modelProvider`, and all `goal*` keys alongside PR fields.

#### Scenario: Round-trip contract and bind

- **WHEN** a card with both PR fields is saved and loaded
- **THEN** both string values are unchanged

#### Scenario: Omit when unset

- **WHEN** a card has no PR fields
- **THEN** serialized JSON for that task omits `prCompletionContract` and `prBoundUrl`

---

### Requirement: Persist pr_completion_rejected events

Event log serialize and parse MUST accept `card.pr_completion_rejected` with payload `{ cardId, reason, checkLinks, timestamp }` where `reason` is a non-empty string and `checkLinks` is an array of `{ name, url, state }` objects. Malformed payloads MUST be rejected. Domain MUST expose an internal `BoardCommand` type `recordPrCompletionRejected` (not in guest `APPLY_TYPES`) applied via `applyBoardCommand`, returning `BoardCommandResult` with exactly one such event and contiguous seq. It MUST NOT change card column or PR bind fields.

#### Scenario: Reject helper does not move card

- **WHEN** `recordPrCompletionRejected` is applied to a `review` card
- **THEN** the card remains in `review` and events gain one `card.pr_completion_rejected`

#### Scenario: Malformed rejection event rejected

- **WHEN** an event payload omits `reason` or uses a non-array `checkLinks`
- **THEN** parse fails validation
