## MODIFIED Requirements

### Requirement: Detail UI on both surfaces

While production uses the unavailable PR checks adapter, both panel and page MUST NOT expose a card-detail control with `data-testid="pr-completion-contract"` for setting a new contract and MUST NOT offer UI to set `prCompletionContract`. Bound URL display for legacy stored fields MAY remain read-only if the card already has `prBoundUrl`. Complete/move error UI MUST still show HTTP 400 reasons from the gate when a legacy contract remains on a card. `boardReady.ts` MUST retain zero `saveBoard(` calls.

#### Scenario: Both surfaces expose contract field

- **WHEN** a card detail is open on the panel and on the page and production uses the unavailable adapter
- **THEN** neither surface shows `data-testid="pr-completion-contract"` for editing a new contract

#### Scenario: Surfaces hide contract editor

- **WHEN** a card detail is open on the panel and on the page and the card has no PR fields
- **THEN** neither surface shows `data-testid="pr-completion-contract"`

#### Scenario: boardReady has no saveBoard

- **WHEN** `boardReady.ts` is searched for `saveBoard(`
- **THEN** there are zero matches

### Requirement: Contract shape validation on update

`updateCard` MUST accept optional `prCompletionContract: string | null`. When the key is absent, both PR fields MUST remain unchanged. When the value is `null`, empty, or whitespace, the update MUST omit both `prCompletionContract` and `prBoundUrl`. While the production unavailable adapter is in force, `updateCard` MUST reject any attempt to set a non-cleared `prCompletionContract` with an explicit error stating that pull request completion checks are not available (exact string locked in tasks). Living shape validation (`owner/repo`, PR URL pathname rule, `Invalid pull request completion contract`) MAY remain for tests that inject a working port. A non-blank contract edit MUST NOT clear or change an existing `prBoundUrl` when setting is allowed. `updateCard` wire that includes a `prBoundUrl` key MUST return HTTP 400 `Invalid apply wire`.

#### Scenario: Clear contract clears bind

- **WHEN** a card has contract and `prBoundUrl` and `updateCard` sets `prCompletionContract` to `null`
- **THEN** both fields are omitted from the stored card

#### Scenario: Non-clear edit keeps bind

- **WHEN** a card has `prBoundUrl` `https://github.com/acme/app/pull/1` and `updateCard` sets a different valid contract string under a working port test harness
- **THEN** `prBoundUrl` remains `https://github.com/acme/app/pull/1`

#### Scenario: Invalid shape rejected

- **WHEN** `updateCard` sets `prCompletionContract` to `not a contract` under a working port test harness
- **THEN** the response is an error with `Invalid pull request completion contract` and the card is unchanged

#### Scenario: URL search ignored for shape

- **WHEN** `updateCard` sets `prCompletionContract` to `https://github.com/acme/app/pull/2?check=1` under a working port test harness
- **THEN** the contract is accepted as valid shape

#### Scenario: Setting contract is rejected in production mode

- **WHEN** `updateCard` sets `prCompletionContract` to a valid-shaped `owner/repo` under the unavailable adapter policy
- **THEN** the response is an error naming that PR checks are not available and the card is unchanged

#### Scenario: Clear contract still works

- **WHEN** a card has contract and `prBoundUrl` and `updateCard` sets `prCompletionContract` to `null`
- **THEN** both fields are omitted from the stored card