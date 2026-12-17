## ADDED Requirements

### Requirement: Service start sweeps gone sessions

`listen` MUST pass the host `sessions.status` port into the service. On service start, before startup claim passes, the service MUST call that port for every `running` card with `assigneeSessionId` on each non-archived board, including `goal === true`. HTTP 404 MUST reclaim that card per `board-dispatcher`. Any other result or rejection MUST leave the card in place. The sweep MUST run even when `waitingInputPollSeconds` is unset. A service handle constructed without the port MUST NOT call status and MUST NOT mark a session gone. The service MUST NOT declare `contributes.schedule`.

#### Scenario: Startup 404 returns the card to ready before claim

- **WHEN** the service starts with a `running` card whose status port rejects with `ServiceHostError.status === 404`, `dispatchFailureLimit` unset, and `maxConcurrentRunning` set
- **THEN** a claim pass starts that card and it ends `running` with a new session id

#### Scenario: Unset poll interval still sweeps on start

- **WHEN** `waitingInputPollSeconds` is unset and a `running` card's status is HTTP 404 at service start
- **THEN** the card is reclaimed without arming a timer

### Requirement: Poller tick is the only periodic claim wake

`src/service/main.ts` MUST wire the waiting-input poller so each tick enqueues one dispatcher claim pass for that slug. The poller module MUST remain the only timer. `src/service/app.ts` MUST NOT contain `setTimeout` or `setInterval`.

#### Scenario: One tick enqueues one claim pass

- **WHEN** `waitingInputPollSeconds` is set and the poller fires once for a board
- **THEN** one claim pass is enqueued for that slug and no second timer is created

## MODIFIED Requirements

### Requirement: Triage column session events retry instead of review

`findSessionCards` for a terminal session event MUST also match a card in `triage` whose `assigneeSessionId` equals the event session id. For that card, `turn-finished` and `turn-failed` MUST NOT apply `requestReview`. They MUST omit `assigneeSessionId` and `triageAgentPending`, MUST leave `columnId` as `triage` unless the shared failure limit parks the card, MUST set `triageAgentError`, and MUST enqueue a claim pass. The error text for `turn-finished` MUST be `Triage agent ended without decompose`. The error text for `turn-failed` MUST be the living turn-failed reason. `turn-finished` on a triage card MUST NOT increment `dispatchFailureCount`. `turn-failed` on a triage card MUST use the unified counter in `board-dispatcher`: unset limit leaves the count omitted and the card in `triage`; a count still below the limit leaves the card in `triage` with the count stored; a count at the limit MUST `blockCard` with `needs_input` and that turn-failed reason. `question-asked` and `permission-asked` on that triage card MUST still use the living await-input path only when the card is `running`; on a `triage` card they MUST be ignored without a column change.

#### Scenario: Turn finished on a triage card stores the error

- **WHEN** `turn-finished` arrives for a session id attached to a card in `triage` that has no `triageDecomposedChildIds` and `dispatchFailureLimit` is unset
- **THEN** the card stays in `triage`, `assigneeSessionId` is omitted, `triageAgentError` is `Triage agent ended without decompose`, `dispatchFailureCount` is omitted, and a claim pass is enqueued

#### Scenario: Turn finished does not request review

- **WHEN** the same triage turn-finished event is planned
- **THEN** the card column is not `review`

#### Scenario: Triage turn-failed at the limit blocks

- **WHEN** `dispatchFailureLimit` is 1 and `turn-failed` arrives for a triage card with a session
- **THEN** the card is `blocked` with `blockType: 'needs_input'` and the turn-failed reason, and it is not left in `triage`
