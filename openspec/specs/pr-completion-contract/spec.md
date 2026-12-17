# pr-completion-contract Specification

## Purpose

Slice 26 adds an optional pull-request completion contract on cards (`prCompletionContract` / sticky `prBoundUrl`). The host service owns a required `PrCompletionChecksPort` gate before existing-card transitions into `done`: green binds once, rejected/inaccessible journals `card.pr_completion_rejected` and returns HTTP 400 without moving. Production wires an unavailable adapter (always inaccessible). Guests edit the contract via `updateCard`; plugin show/complete surface fields and errors. Swarm create-as-done and empty-contract cards stay ungated. Fields from slices 22–25 are preserved.

## Requirements

### Requirement: Optional PR completion contract fields

A card MUST support optional omit-when-unset fields `prCompletionContract` (user declaration) and `prBoundUrl` (sticky absolute URL bound only on first green success). Canonical field order after goal hashes MUST place `prCompletionContract` then `prBoundUrl`. Guest and `createCard` wire MUST NOT set `prBoundUrl`. `createCard` and plugin create MUST reject wire that includes `prCompletionContract` or `prBoundUrl` with HTTP 400 `Invalid apply wire` and MUST NOT write.

#### Scenario: Absent fields mean local work

- **WHEN** a card has neither `prCompletionContract` nor `prBoundUrl`
- **THEN** complete and move-to-done proceed without calling the checks port

#### Scenario: Create wire forbids PR keys

- **WHEN** `createCard` is posted with `prCompletionContract` or `prBoundUrl` on the input
- **THEN** the response is HTTP 400 with `Invalid apply wire` and the document is unchanged

---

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
---

### Requirement: PrCompletionChecksPort and unavailable production adapter

The service MUST require a `PrCompletionChecksPort` on its options (no in-app fallback). Production `main.ts` MUST pass `createUnavailablePrCompletionChecksPort()` which ALWAYS returns `{ status: 'inaccessible', reason: 'Pull request checks are inaccessible', checkLinks: [] }` and MUST NOT throw. The port MUST NOT perform forge writes. This extension MUST NOT declare `sourceControl` or invent GitHub HTTP clients. Port throw or non-conforming return MUST be treated as inaccessible with reason `Pull request checks are inaccessible`.

Adapters (including test fakes) MUST map required-check states `missing`, `pending`, `failed`, `cancelled`, `stale`, and `unread`, and any other non-success state, to `rejected`. Only unambiguous all-required success MUST map to `green`. Closed, merged, or not-open PRs MUST map to `rejected` (never `green`, never bind). For `kind: 'repo'`, zero open PRs MUST return `rejected` with reason `No open pull request for owner/repo`; more than one open PR MUST return `rejected` with reason `Ambiguous open pull requests for owner/repo`; count ambiguity MUST never use `inaccessible`. When returning `rejected` with known individual checks, `checkLinks` MUST be non-empty; empty `checkLinks` is allowed only for `inaccessible`.

#### Scenario: Unavailable adapter blocks done

- **WHEN** a card has a valid contract and production unavailable port is wired and complete is requested
- **THEN** the card stays out of `done`, a `card.pr_completion_rejected` event is recorded with that reason, and the apply returns HTTP 400 with that reason

#### Scenario: Empty contract never calls port

- **WHEN** complete runs on a card with no PR fields
- **THEN** the checks port is not invoked

#### Scenario: Pending required check rejects

- **WHEN** the port returns `rejected` because a required check is `pending` with one check link
- **THEN** the card is not in `done`, the rejection event has non-empty `checkLinks`, and the response is HTTP 400

#### Scenario: Repo with no open PR rejects

- **WHEN** the contract is `acme/app` and the port returns `rejected` with reason `No open pull request for owner/repo`
- **THEN** the card is not in `done` and that reason is in the event and HTTP 400 body

#### Scenario: Ambiguous open PRs reject

- **WHEN** the contract is `acme/app` and the port returns `rejected` with reason `Ambiguous open pull requests for owner/repo`
- **THEN** the card is not in `done` and no `prBoundUrl` is set

#### Scenario: Closed PR rejects without bind

- **WHEN** the port returns `rejected` because the PR is closed
- **THEN** the card is not in `done` and `prBoundUrl` remains unset

---

### Requirement: Service gate before existing-card done

For `completeCard` and for `moveCard` with `columnId: 'done'` on an existing card that has `prCompletionContract` and/or `prBoundUrl`, the service MUST run this order under the apply mutex: wire validation; load card; blank-summary and already-in-done move prechecks; shared domain done eligibility (goal match); build query (`bound-url` if bound, else `contract-url` or `repo`); await port; on `green` with valid `prUrl` apply the domain done command (which MUST preserve existing PR fields unchanged), then set `prBoundUrl` from `prUrl` only when previously unset on the in-memory board, then one write; on `rejected`/`inaccessible` write only the rejection journal, emit once, return HTTP 400 with `reason`. `green.prUrl` MUST be a non-empty absolute URL matching the PR pathname rule; otherwise treat as inaccessible. Once `prBoundUrl` is set, later green applies MUST leave it unchanged. Re-complete of an already-`done` card remains gated: reject leaves the card in `done` with a rejection event and no bind change. `createCard` create-as-done (including swarm) MUST NOT run this gate.

#### Scenario: Green binds on first success

- **WHEN** a card has contract URL and no bind and the port returns green with `prUrl` `https://github.com/acme/app/pull/3`
- **THEN** the card is `done`, `prBoundUrl` is that URL, and no rejection event is written

#### Scenario: Repo contract green binds prUrl

- **WHEN** a card has contract `acme/app` and no bind and the port returns green with `prUrl` `https://github.com/acme/app/pull/9`
- **THEN** the card is `done` and `prBoundUrl` is `https://github.com/acme/app/pull/9`

#### Scenario: Invalid green prUrl treated as inaccessible

- **WHEN** the port returns `green` with `prUrl` equal to an empty string
- **THEN** the card is not in `done`, a rejection event uses reason `Pull request checks are inaccessible`, and no bind is set

#### Scenario: Later green does not replace bind

- **WHEN** a card already has `prBoundUrl` `https://github.com/acme/app/pull/3` and green returns a different `prUrl`
- **THEN** after successful complete `prBoundUrl` remains `https://github.com/acme/app/pull/3`

#### Scenario: Rejected checks keep previous status

- **WHEN** the port returns `rejected` with reason and check links
- **THEN** the card column is unchanged, events include `card.pr_completion_rejected`, and the response is HTTP 400 with that reason

#### Scenario: Re-complete done card reject stays done

- **WHEN** a card already in `done` with a contract is completed again and the port returns rejected
- **THEN** the card remains in `done`, a rejection event is recorded, and `prBoundUrl` is unchanged

#### Scenario: Bound URL used on re-complete

- **WHEN** `prBoundUrl` is set and `prCompletionContract` text differs
- **THEN** the port query kind is `bound-url` with the bound URL

#### Scenario: Swarm create-as-done skips gate

- **WHEN** `applySwarmTemplate` creates a root in `done`
- **THEN** the checks port is not invoked for that create

---

### Requirement: Rejection journal event

Domain helper `recordPrCompletionRejected` MUST append event kind `card.pr_completion_rejected` with payload `{ cardId, reason, checkLinks, timestamp }` where `reason` is non-empty and `checkLinks` is an array (MAY be empty for inaccessible). This helper MUST NOT be a guest APPLY type. The card events UI MUST show a timeline label that includes the reason.

#### Scenario: Inaccessible event allows empty links

- **WHEN** the port returns inaccessible with empty `checkLinks`
- **THEN** the stored event has non-empty `reason` and `checkLinks` equal to `[]`

#### Scenario: Timeline shows rejection reason

- **WHEN** a rejection event exists and the card events section is open
- **THEN** the timeline label includes the rejection reason

---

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
