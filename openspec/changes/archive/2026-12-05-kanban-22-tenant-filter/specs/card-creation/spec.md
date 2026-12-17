## ADDED Requirements

### Requirement: CreateCard tenant inheritance and parentIds

`CreateCardInput` MUST allow optional `tenant?: string | null` and optional `parentIds?: readonly string[]` beside living fields. Domain `createCard` MUST accept only `string | null | absent` for `tenant` and `readonly string[] | absent` for `parentIds` (service rejects other types as `Invalid apply wire` before domain on non-replay paths).

On a keyed idempotent **hit**, request `tenant` and `parentIds` MUST NOT be read or validated. Living empty-title and unknown-column gates MUST still run before key lookup.

Non-replay order after living title/column/id gates:

1. `parentIds` absent or `[]` → omit on card. Otherwise validate the full list in array order with living link messages as if linking each parent onto the new id (first failure aborts; board unchanged).
2. If requested `columnId === 'ready'` and any accepted parent has `!isClosedColumn(columnId)`, persisted column MUST be `todo`; otherwise the requested column. `card.created.columnId` MUST equal the **persisted** column. No `card.moved` for that demotion. Create still prepends the card and appends only `card.created` (no `card.linked`).
3. Tenant: key absent → first accepted parent with non-empty `tenant`, else omit. Key present: value equal to `NO_TENANT_FILTER_OPTION_ID` → throw `Tenant label is reserved`; `null` / `''` / whitespace-only → omit; other string → store verbatim (no inherit).

Guest create form MUST remain title-only. Human `onCreateCard(columnId, title)` MUST omit `tenant` and `parentIds`.

#### Scenario: Inherit first non-empty parent tenant in pass order

- **WHEN** parents `p1` (no tenant), `p2` (`tenant: 'acme'`), `p3` (`tenant: 'other'`) exist and create runs without a `tenant` key with `parentIds: ['p1', 'p2', 'p3']`
- **THEN** the new card has `tenant: 'acme'` and `parentIds: ['p1', 'p2', 'p3']`

#### Scenario: Explicit empty overrides inheritance

- **WHEN** parent `p1` has `tenant: 'acme'` and create runs with `tenant: ''` and `parentIds: ['p1']`
- **THEN** the new card has no `tenant` key and still stores `parentIds: ['p1']`

#### Scenario: Explicit non-empty overrides inheritance

- **WHEN** parent `p1` has `tenant: 'acme'` and create runs with `tenant: 'other'` and `parentIds: ['p1']`
- **THEN** the new card has `tenant: 'other'`

#### Scenario: Ready with open parent demotes without wake event mismatch

- **WHEN** create requests `columnId: 'ready'` with `parentIds` including an open parent
- **THEN** the card is stored in `todo`, `card.created.columnId` is `todo`, and no dispatcher wake is enqueued for that create

#### Scenario: Reserved tenant label rejected

- **WHEN** create runs with `tenant` equal to `NO_TENANT_FILTER_OPTION_ID`
- **THEN** create throws `Tenant label is reserved` and the board is unchanged

#### Scenario: Replay ignores tenant and parentIds

- **WHEN** key `k1` maps to an existing card and a replay create sends different `tenant` and `parentIds`
- **THEN** the response `cardId` is the existing card, the stored tenant and parentIds are unchanged, and no parent validation runs for the replay payload

#### Scenario: Guest form omits tenant

- **WHEN** panel and page create form markup is inspected
- **THEN** there is no tenant field; only living Title / Create / Cancel controls appear

#### Scenario: Missing parent id aborts before insert

- **WHEN** create runs with `parentIds: ['ghost']` and no such card exists
- **THEN** create throws `Card not found: ghost` and the board is unchanged

#### Scenario: Self parent id rejected

- **WHEN** create runs with `input.id` `c1` and `parentIds: ['c1']`
- **THEN** create throws `Card cannot depend on itself: c1` and the board is unchanged

#### Scenario: Persisted ready with closed parents still wakes

- **WHEN** create requests `ready` with only closed parents
- **THEN** the card is stored in `ready`, `card.created.columnId` is `ready`, and a claim+stale wake is enqueued as today

Living wake rule “create into ready” is interpreted as **persisted** `columnId === 'ready'` only (demoted `todo` does not wake).
