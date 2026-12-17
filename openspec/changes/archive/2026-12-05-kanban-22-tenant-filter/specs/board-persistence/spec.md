## ADDED Requirements

### Requirement: Tenant card and filter field round-trip

`serializeBoardState` / `deserializeBoardState` MUST round-trip optional task `tenant` and optional `filters.tenant` (including `filters.tenant === ''`). Canonical task key order MUST place `tenant` after `attachments`. When `'tenant' in` a raw task, the value MUST be a string with at least one non-whitespace character (stored verbatim); `''`, whitespace-only, or non-string MUST throw `Invalid task record: malformed fields`. Filter `tenant` MUST accept `''` or any string; non-string MUST throw `Invalid board payload in storage`. Every other command's serialize path MUST preserve card `tenant` when present.

#### Scenario: Round-trip card tenant and empty filter

- **WHEN** a board has a card with `tenant: 'acme'` and `filters: { search: 'x', tenant: '' }`
- **THEN** serialize then deserialize yields the same tenant on the card, `filters.tenant === ''`, serialized task key `tenant` appears immediately after `attachments` when both are present, and filter keys appear in order `search` then `tenant`

#### Scenario: Empty card tenant rejected on load

- **WHEN** raw JSON has a task with `tenant: ''`
- **THEN** deserialize throws `Invalid task record: malformed fields`
