## MODIFIED Requirements

### Requirement: turn-failed moves the card to Blocked

For a matched Running attempt, the service MUST distinguish explicit provider quota exhaustion and transport or infrastructure unavailability from a human question, permission request or ordinary turn failure. Preserve the original diagnostic and machine cause. Recognized unavailable conditions MUST stop further prompts for that attempt, close it once and park the card as `capability` without inventing `awaitingInput`, requesting review or starting decomposition. Unrelated activity or a timer tick is not evidence of recovery. Real permission and question events retain their existing session-resume path.

For other failed turns use the existing configured recovery nudge policy when session control is present. A sent nudge MUST NOT increment `dispatchFailureCount`. When no nudge is sent or the configured budget is exhausted, apply unified failure accounting once. Below a configured limit, close the open attempt as abandoned without summary, detach, best-effort stop the session, return to Ready subject to the active gates and wake the dispatcher. At the configured threshold or with no limit, block with the machine failure diagnostic and no active session. With no limit the count MUST remain omitted.

The failure reason MUST be `Agent turn failed: ` followed by the non-blank trimmed error type and message joined with `: `. Preserve the full message. If neither is usable, use `TURN_FAILED_REASON` (`Agent turn failed`). Parent status MUST NOT affect handling. A missing session with no terminal event remains the responsibility of orphan reconciliation.

#### Scenario: Quota exhausted

- **WHEN** a confirmed provider quota error arrives for a Running attempt
- **THEN** it is recorded as a quota failure, not a human question, and the board does not send recovery prompts against the same unavailable provider

#### Scenario: Transport failure

- **WHEN** the provider reports transport unavailability
- **THEN** the diagnostic is preserved, the card is Blocked and no child or permission request is created

#### Scenario: Failed turn blocks with type and message

- **WHEN** an ordinary failure has type `Error`, message `build failed`, no nudge and no limit
- **THEN** the card parks with `Agent turn failed: Error: build failed`

#### Scenario: Blank message keeps only the type

- **WHEN** the message contains whitespace and a usable type exists at park
- **THEN** only the trimmed type follows the failure prefix

#### Scenario: Failed turn with open parents still blocks with the failure text

- **WHEN** a failed worker with an open parent must park
- **THEN** the original diagnostic is retained regardless of parent state

#### Scenario: Recovery nudge before first block

- **WHEN** an ordinary failure qualifies for a configured recovery nudge
- **THEN** the nudge is sent on the open attempt without counting another dispatch failure

#### Scenario: Missing or malformed error uses the constant text

- **WHEN** an unhandled failure has no usable error fields, no applicable nudge and no configured failure limit
- **THEN** the card is Blocked with `Agent turn failed`, no fabricated question, no failure count and no attached session

#### Scenario: Blank type keeps only the message

- **WHEN** only a non-blank message is available and the attempt parks
- **THEN** the diagnostic contains the prefix and the trimmed message without an empty type separator

#### Scenario: Failed turn after nudge budget blocks with type and message

- **WHEN** a typed ordinary failure exhausts the configured nudges and must park
- **THEN** the diagnostic includes both the type and full message without sending another nudge

#### Scenario: Missing or malformed error uses the constant text after budget

- **WHEN** no usable diagnostic is available at park after configured nudges
- **THEN** the block reason is `TURN_FAILED_REASON`

#### Scenario: Under the limit the card returns to ready

- **WHEN** an ordinary failure counts below the configured limit and the card remains eligible
- **THEN** the abandoned attempt closes, the worker detaches and the card returns to Ready

#### Scenario: The next failure reaches blocked without an unblock

- **WHEN** a subsequent ordinary failure reaches the configured limit
- **THEN** the card parks in Blocked with the last reason and no intervening unblock is required

## ADDED Requirements

### Requirement: Late terminal events cannot settle replacement work

The service MUST match terminal events to the current session and attempt before modifying a card. Evidence for a detached background operation MUST be correlated under `background-run-tracking` independently of whether the agent's turn ended.

#### Scenario: A former session ends after contention

- **WHEN** the former worker sends a terminal event after the card started waiting for a resource
- **THEN** the event cannot request review, block the card again, or clear the resource wait
