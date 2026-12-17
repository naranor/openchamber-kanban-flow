## ADDED Requirements

### Requirement: Runtime pin on apply and show JSON

`createCard` / `updateCard` apply wire MUST accept optional `skills`, `model`, and `modelProvider` with the same type gates as tenant (`Invalid apply wire` for wrong types on non-replay paths). Show JSON for `GET /v1/cards/:id` MUST include each pin field only when present on the card and MUST omit them when absent. `ServiceSessionStartInput` / `createHostSessionStarter` MUST accept optional `model` and pass it to `host.sessions.start` only when set.

#### Scenario: Show JSON includes pin when present

- **WHEN** a card has `skills: ['a']`, `model: 'm'`, `modelProvider: 'p'` and `GET /v1/cards/:id` runs
- **THEN** the JSON includes those three fields and omits none of them

#### Scenario: Invalid update pin type

- **WHEN** apply `updateCard` sends `model: 1`
- **THEN** the response is `Invalid apply wire` and the board is unchanged

### Requirement: POST session start for pinned manual Start

The service MUST expose authenticated `POST /v1/session/start` with the same Bearer rules as other `/v1/*` routes. Body MUST be only `{ boardSlug, cardId }`. Missing `boardSlug` MUST return 400 `boardSlug is required`. Unknown board MUST return 404 `Board not found: …`. Under the catalog mutex the handler MUST reload the card, run `validateCardReadyToStart`, build prompt via `buildSessionStartPromptWithPin`, resolve model mapping, re-check guest title/prompt bounds and SDK model trim/max 256, then call `sessions.start` **outside** the mutex. Success MUST return `{ sessionId, directory }` (`directory` may be null). Failure / no `sessionId` MUST error to the caller without applying `startCardSession` and without opening a run attempt. Guest callers MUST NOT send prompt or model in the body. `sessions.start` MUST remain only in `src/service/**`.

#### Scenario: Session start route rebuilds from document

- **WHEN** `POST /v1/session/start` receives `{ boardSlug: 'default', cardId: 'c1' }` for a ready pinned card
- **THEN** the service rebuilds WithPin prompt and model from the stored card and calls `sessions.start` with those values

#### Scenario: Session start rejects missing boardSlug

- **WHEN** `POST /v1/session/start` omits `boardSlug`
- **THEN** the response is 400 with `boardSlug is required`

#### Scenario: Session start failure does not apply

- **WHEN** `sessions.start` fails for a pinned card via this route
- **THEN** the card remains `ready` with no new open attempt and no `startCardSession` apply

#### Scenario: Session start reloads latest pin

- **WHEN** guest Phase 1 saw `model: 'old'` and before `POST /v1/session/start` the card is updated to `model: 'new'`
- **THEN** `sessions.start` receives model derived from `new`, not `old`

#### Scenario: Session start unknown card

- **WHEN** `POST /v1/session/start` names a `cardId` absent from the board
- **THEN** the service errors with `Card not found: <cardId>` and does not call `sessions.start`
