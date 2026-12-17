## ADDED Requirements

### Requirement: Runtime pin card field round-trip

`serializeBoardState` / `deserializeBoardState` MUST round-trip optional task `skills`, `model`, and `modelProvider`. Canonical task key order MUST place them immediately after `tenant` (`…, attachments, tenant, skills, model, modelProvider`). When `'skills' in` a raw task, the value MUST be a non-empty array of strings each with at least one non-whitespace character and no `\n`/`\r`; otherwise `Invalid task record: malformed fields`. When `'model'` or `'modelProvider' in` raw, each MUST be a non-whitespace string; otherwise the same malformed error. If `modelProvider` is present, `model` MUST also be a non-whitespace string; if both are present, `model` MUST NOT contain `/`; otherwise `Invalid task record: malformed fields`. Empty arrays / empty strings MUST NOT be accepted. Every command’s serialize path MUST preserve pin keys when present on existing cards.

`CardUpdatedField` / `CARD_UPDATED_FIELDS` MUST include `tenant`, `skills`, `model`, and `modelProvider` after `priority` in that order so journal parse/serialize accepts pin `changedFields`.

#### Scenario: Round-trip pin after tenant

- **WHEN** a board has a card with `tenant: 'acme'`, `skills: ['a']`, `model: 'm'`, `modelProvider: 'p'`
- **THEN** serialize then deserialize yields the same fields and serialized keys appear in order `tenant`, `skills`, `model`, `modelProvider` after `attachments` when present

#### Scenario: Empty skills array rejected on load

- **WHEN** raw JSON has a task with `skills: []`
- **THEN** deserialize throws `Invalid task record: malformed fields`

#### Scenario: Provider without model rejected on load

- **WHEN** raw JSON has a task with `modelProvider: 'p1'` and no `model`
- **THEN** deserialize throws `Invalid task record: malformed fields`

#### Scenario: Model slash with provider rejected on load

- **WHEN** raw JSON has a task with `model: 'a/b'` and `modelProvider: 'p1'`
- **THEN** deserialize throws `Invalid task record: malformed fields`
