## ADDED Requirements

### Requirement: UpdateCard optional tenant

`UpdateCardInput` MUST allow optional `tenant?: string | null`. When the `tenant` key is absent, `updateCard` MUST leave `card.tenant` unchanged. When present, the value MUST be `null` or a `string` at the service boundary (otherwise `Invalid apply wire`); domain then: `null` / `''` / whitespace-only → omit `tenant`; value equal to `NO_TENANT_FILTER_OPTION_ID` → throw `Tenant label is reserved`; other string → store verbatim. Title/description/priority edits that omit `tenant` MUST preserve an existing tenant.

`CardUpdatedField` MUST become `'title' | 'description' | 'priority' | 'tenant'` with canonical order `title`, `description`, `priority`, `tenant`. A tenant-only change MUST append `card.updated` with `changedFields` including `tenant`.

Both surfaces' detail panel MUST expose a tenant text field. On save after the user edited that field, empty input MUST send `tenant: null` (or `''`); non-empty MUST send the string verbatim. The key MUST NOT be omitted when the tenant field was part of the edit payload.

#### Scenario: Absent tenant key preserves label

- **WHEN** a card has `tenant: 'acme'` and `updateCard` runs with a new title and no `tenant` key
- **THEN** the card still has `tenant: 'acme'`

#### Scenario: Clear tenant via null

- **WHEN** a card has `tenant: 'acme'` and `updateCard` runs with `tenant: null`
- **THEN** the card has no `tenant` key and `card.updated` lists `tenant` in `changedFields`

#### Scenario: Detail empty field clears tenant

- **WHEN** the user clears the detail tenant field and saves on panel and on page
- **THEN** each surface applies update with `tenant: null` or `tenant: ''` and the card omits `tenant`

#### Scenario: Unchanged tenant does not grow changedFields

- **WHEN** a card has `tenant: 'acme'` and `updateCard` runs with `tenant: 'acme'` and the same title/description/priority
- **THEN** either no `card.updated` is appended or `changedFields` omits `tenant` and the journal does not record a tenant change

#### Scenario: Reserved tenant label rejected on update

- **WHEN** `updateCard` runs with `tenant` equal to `NO_TENANT_FILTER_OPTION_ID`
- **THEN** it throws `Tenant label is reserved` and the board is unchanged

Guest/plugin `updateCard` wire MUST allow optional `tenant` beside living `id`, `title`, `description`, and `priorityText`.
