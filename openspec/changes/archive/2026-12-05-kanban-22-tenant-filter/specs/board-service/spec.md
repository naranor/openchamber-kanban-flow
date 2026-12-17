## ADDED Requirements

### Requirement: Tenant fields on apply and show JSON

Service apply MUST accept optional `tenant` and `parentIds` on `createCard` input and optional `tenant` on `updateCard` and `setBoardFilters` input for the selected `boardSlug`. On non-replay create/update, a present `tenant` value that is neither `null` nor a `string` MUST return `400` with message `Invalid apply wire` before domain. A present non-array `parentIds` on non-replay create MUST likewise return `Invalid apply wire`. Keyed create replay MUST NOT validate those fields.

`GET /v1/cards/:id` show JSON MUST include `tenant` only when the card has the key and MUST omit it when absent. Entries in `parents` MUST NOT include `tenant`. Sole writer and `boardSlug` rules are unchanged.

#### Scenario: Show includes tenant when present

- **WHEN** card `c1` has `tenant: 'acme'` and `GET /v1/cards/c1` runs
- **THEN** the JSON body includes `tenant: 'acme'` and each `parents[]` object has no `tenant` key

#### Scenario: Non-string tenant on create is invalid wire

- **WHEN** non-replay createCard sends `tenant: 1`
- **THEN** the response is 400 with message `Invalid apply wire` and the board is unchanged

#### Scenario: Non-string tenant on setBoardFilters is invalid wire

- **WHEN** `setBoardFilters` sends `tenant: 1`
- **THEN** the response is 400 with message `Invalid apply wire` and the board is unchanged

Living card show JSON field lists are extended: optional `tenant` on the card object when present; `parents[]` entries stay without `tenant`.
