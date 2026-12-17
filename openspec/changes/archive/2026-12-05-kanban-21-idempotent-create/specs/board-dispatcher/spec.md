## ADDED Requirements

### Requirement: Replay createCard does not wake dispatcher

`wakeModeAfterApply` for a mutating first `createCard` that inserts a new card into `ready` MUST continue to enqueue claim+stale per living create-into-ready rules. A keyed create **replay** (early no-write return) MUST enqueue neither claim nor stale passes, including when the existing card is already in `ready` and the request `columnId` is `ready`.

#### Scenario: First ready create still wakes

- **WHEN** a first (non-replay) create inserts a new card into `ready`
- **THEN** claim+stale is enqueued after persist

#### Scenario: Replay of ready card wakes neither

- **WHEN** key `k1` already maps to a card in `ready` and a keyed replay create requests `columnId: "ready"`
- **THEN** no claim or stale dispatcher pass is enqueued for that apply
