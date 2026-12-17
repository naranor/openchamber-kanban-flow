## MODIFIED Requirements

### Requirement: Raw moveCard block parity

Raw `moveCard` into `blocked` MUST stay allowed when placement allows it, MUST close an open run as `blocked` without a summary, and MUST NOT set block fields. Raw leave of an active block MUST be allowed only to `triage`, MUST NOT emit `card.unblocked`, and MUST keep `blockReason` and `blockRetryCount`. Product UI MUST use that Triage `moveCard`. Other exits MUST use unblock, except complete to `done` and the service-internal `resumeBlockedSession` (Blocked to Running, only for a card with `awaitingInput`, see `waiting-input-session-resume`). `resumeBlockedSession` MUST NOT be reachable from product UI, agent tools, or `POST /v1/apply`.

#### Scenario: Raw move to blocked leaves retry fields untouched

- **WHEN** raw `moveCard` moves a specified running leaf with an open attempt to `blocked`
- **THEN** the attempt closes as `blocked` with no `summary`, and the card has no block retry fields set

#### Scenario: Raw move out of blocked keeps memory without card.unblocked

- **WHEN** raw `moveCard` moves a card from `blocked` to `triage` with `blockReason` and `blockRetryCount` set
- **THEN** the journal has no `card.unblocked`, and the card keeps `blockReason` and `blockRetryCount`

#### Scenario: Raw move out of blocked to Ready is refused

- **WHEN** raw `moveCard` moves that card to `ready`
- **THEN** it throws `Cannot move card out of Blocked until the error is resolved`

#### Scenario: Raw move out of blocked to Running is refused

- **WHEN** raw `moveCard` moves a card with `awaitingInput` from `blocked` to `running`
- **THEN** it throws `Cannot move card out of Blocked until the error is resolved`
