## ADDED Requirements

### Requirement: Plugin create and show tenant fields

`kanban_create` MUST accept optional `tenant` and optional `parentIds`. Omitting `tenant` MUST mean inherit on create. Sending `null` or `""` MUST mean explicit empty (no inherit). A non-empty string MUST be forwarded verbatim. Optional `parentIds` MUST be forwarded as an array of strings when present. Living local checks for empty title / unknown column / empty `boardSlug` MUST still run before HTTP.

`kanban_show` success content MUST include `tenant` when the show JSON has the key and MUST omit it when absent.

#### Scenario: Create omits tenant to inherit

- **WHEN** `kanban_create` is called with `parentIds` and without a `tenant` field while a parent has `tenant: 'acme'`
- **THEN** apply omits `tenant`, and the created card stores `tenant: 'acme'`

#### Scenario: Show cites tenant when present

- **WHEN** `kanban_show` runs for a card with `tenant: 'acme'`
- **THEN** the tool success content includes that tenant label

#### Scenario: Explicit null tenant does not inherit

- **WHEN** a parent has `tenant: 'acme'` and `kanban_create` sends `tenant: null` with that parent in `parentIds`
- **THEN** the created card omits `tenant`

#### Scenario: Explicit empty string tenant does not inherit

- **WHEN** a parent has `tenant: 'acme'` and `kanban_create` sends `tenant: ""` with that parent in `parentIds`
- **THEN** the created card omits `tenant`

Living `kanban_show` field lists are extended with optional `tenant` when present on the card.
