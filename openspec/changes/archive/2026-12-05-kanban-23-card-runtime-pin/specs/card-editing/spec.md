## ADDED Requirements

### Requirement: UpdateCard optional runtime pin

`UpdateCardInput` MUST allow optional `skills?: readonly string[] | null`, `model?: string | null`, and `modelProvider?: string | null`. When a pin key is absent, `updateCard` MUST leave that field unchanged (and MUST preserve `tenant`, `assigneeSessionId`, and every other existing key). When present, service wire values MUST be `null` or the typed shape (otherwise `Invalid apply wire`). Domain then: `null` / empty / whitespace-only string / empty skills array → omit that field; skills entries MUST each be non-whitespace and MUST NOT contain `\n` or `\r` (else `Skill name must be a single line`); `modelProvider` without a non-empty `model` after the same clear → `Model provider requires model`; when `modelProvider` is set, `model` MUST NOT contain `/` (else `Model must not contain '/' when provider is set`). Clearing `model` (null/empty) MUST also omit `modelProvider` even if that key is absent from the patch.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority' | 'tenant' | 'skills' | 'model' | 'modelProvider'` with canonical order `title`, `description`, `priority`, `tenant`, `skills`, `model`, `modelProvider`. `changedCardFields` MUST treat `skills` as changed when length, order, or any positional element (`===`) differs. A pin-only change MUST append `card.updated` with the corresponding `changedFields`.

Both surfaces' detail panel MUST expose skills (one name per line; blank lines dropped; order preserved), model, and optional provider text fields for every card status. On save after editing those fields, empty input MUST send null/empty for that key; non-empty MUST send the value. Editing the pin on a `running` card MUST NOT call host session APIs.

#### Scenario: Absent pin keys preserve fields and tenant

- **WHEN** a card has `tenant: 'acme'`, `skills: ['a']`, `model: 'm1'` and `updateCard` runs with a new title and no pin keys
- **THEN** the card still has the same `tenant`, `skills`, and `model`

#### Scenario: Clear model also clears provider

- **WHEN** a card has `model: 'm1'` and `modelProvider: 'p1'` and `updateCard` runs with `model: null` without `modelProvider`
- **THEN** the card omits both `model` and `modelProvider` and `card.updated` lists `model` and `modelProvider` in `changedFields`

#### Scenario: Newline skill name rejected

- **WHEN** `updateCard` runs with `skills: ['ok', 'bad\nname']`
- **THEN** it throws `Skill name must be a single line` and the board is unchanged

#### Scenario: Detail pin fields on both surfaces

- **WHEN** the user sets skills lines `alpha` and `beta`, model `gpt`, provider `openai`, and saves on panel and on page
- **THEN** each surface applies update with those values and the card stores them verbatim

#### Scenario: Running card pin edit does not touch host sessions

- **WHEN** a `running` card’s pin fields are saved
- **THEN** no `startSession` / `sessions.start` / `openSession` call is made for that edit

#### Scenario: Provider without model rejected on update

- **WHEN** `updateCard` runs with `modelProvider: 'p1'` and `model: null` (or omitted model while clearing leaves no model)
- **THEN** it throws `Model provider requires model` and the board is unchanged when the resulting card would have provider without model

#### Scenario: Model slash with provider rejected on update

- **WHEN** `updateCard` runs with `model: 'a/b'` and `modelProvider: 'p1'`
- **THEN** it throws `Model must not contain '/' when provider is set` and the board is unchanged
