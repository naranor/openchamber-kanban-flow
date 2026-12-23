## ADDED Requirements

### Requirement: Match results to the operation that produced them

For a tracked background operation the service MUST persist the originating board, card, attempt and reported run identity together. A result MUST identify that operation and come from a confirmed source for the run. An unrelated live process, an idle session, a reused process ID or an incomplete log MUST NOT establish that the operation is active, successful or failed.

#### Scenario: Different work is still running

- **WHEN** the tracked run reports failure while another operation in the same environment remains active
- **THEN** the card shows the actual failure and does not keep waiting for the unrelated operation

#### Scenario: No trustworthy result

- **WHEN** the originating agent stops and no verified result is available
- **THEN** the outcome remains unconfirmed, the missing evidence is visible, and neither success nor a replacement execution is inferred

### Requirement: Safe result delivery

The service MUST retain terminal evidence on the originating attempt, make duplicate delivery idempotent, report conflicting evidence, and keep stale results from changing a newer attempt. It MUST recheck current card state before using a confirmed result. A successful operation alone MUST NOT bypass the card's completion or review requirements.

#### Scenario: Late result

- **WHEN** a previous run reports success after a new attempt starts
- **THEN** the result is attached only to the old attempt and the active attempt and card placement are unchanged

#### Scenario: Replay after restart

- **WHEN** the same verified result arrives again after a restart
- **THEN** no duplicate event, notification, claim or completion occurs
