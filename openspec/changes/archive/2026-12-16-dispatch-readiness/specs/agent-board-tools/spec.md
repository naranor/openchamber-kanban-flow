## ADDED Requirements

### Requirement: kanban_diagnostics reads dispatch idle reasons

`kanban_diagnostics` MUST require a non-blank `boardSlug`. A missing or blank slug MUST return `boardSlug is required` and MUST NOT send a request. The tool MUST `GET /v1/boards/<slug>/dispatch-idle` and MUST NOT apply a command. On `200` the content MUST be one line per reason, in order: a reason without `cardId` is its `message`; a reason with `cardId` is `<cardId>: <message>`. When `maxConcurrentRunning` is unset the content MUST include the line `Dispatcher is off: maxConcurrentRunning is unset`. On a non-2xx response the content MUST be the response `error` string. The tool MUST NOT invent a cap or a project id. `APPLY_TYPES` length MUST stay forty-one.

#### Scenario: Unset cap returns the dispatcher-off line

- **WHEN** `kanban_diagnostics` runs for a board whose `maxConcurrentRunning` is unset
- **THEN** the content includes `Dispatcher is off: maxConcurrentRunning is unset` and no apply command was posted

#### Scenario: Blank slug does not fetch

- **WHEN** `kanban_diagnostics` runs with `boardSlug` `   `
- **THEN** the content is `boardSlug is required` and no GET is sent

#### Scenario: Card reason is prefixed with the card id

- **WHEN** the idle report has `missing_project` for card `c1` with message `Project is required to start`
- **THEN** the content includes the line `c1: Project is required to start`
