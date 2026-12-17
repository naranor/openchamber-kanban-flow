## ADDED Requirements

### Requirement: CreateCard optional runtime pin

Non-replay `createCard` / create-wire MUST accept optional `skills`, `model`, and `modelProvider` with the same storage and validation rules as `updateCard` (including newline reject, provider-requires-model, and `/` reject). When a pin key is absent, the new card MUST omit that field (MUST NOT inherit pin from parents). Keyed idempotent replay MUST NOT read or validate request pin fields and MUST return the existing `cardId` unchanged. The human create form MUST remain title-only.

#### Scenario: Create with model and skills

- **WHEN** create runs with `skills: ['s1']`, `model: 'm1'`, `modelProvider: 'p1'`
- **THEN** the new card stores those fields and omits none of them

#### Scenario: Absent pin does not inherit from parents

- **WHEN** create runs with `parentIds` whose parents have `model`/`skills` and the request omits pin keys
- **THEN** the new card omits `skills`, `model`, and `modelProvider`

#### Scenario: Replay ignores pin

- **WHEN** a keyed create hits an existing card and the request carries different `skills`/`model`
- **THEN** the response is the existing `cardId` and the stored pin is unchanged
