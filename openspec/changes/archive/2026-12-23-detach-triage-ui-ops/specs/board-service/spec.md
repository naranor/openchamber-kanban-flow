## ADDED Requirements

### Requirement: Manual triage run route starts a session without a model call

The service MUST expose authenticated `POST /v1/triage/run` with the same Bearer rules as other `/v1/*` routes. Body MUST be only `{ boardSlug, cardId, mode }`. `mode` MUST be exactly `specify` or `decompose`. Missing `boardSlug` MUST return 400 `boardSlug is required`. Unknown or archived board MUST return 404 `Board not found: <slug>`. Any other body shape MUST return 400 `Invalid apply wire`. The target MUST exist and MUST have `columnId === 'triage'`; otherwise the service MUST reject with `Card is not in triage: <id>` or `Card not found: <id>` and MUST NOT start a session. If the card already has `triageAgentPending === true` or `assigneeSessionId`, the service MUST reject with `Triage is already running: <id>` and MUST NOT start a second session. The service MUST resolve project as the living triage claim does and MUST fail with `Project is required to start` when neither assignment nor `defaultProjectId` exists. Unset `maxConcurrentRunning` MUST NOT by itself reject this manual route. Under the catalog mutex the handler MUST set `triageAgentPending`, clear `triageAgentError`, keep `columnId` `triage`, then call `sessions.start` outside the mutex. `mode` `decompose` MUST use `buildTriageAgentPrompt`. `mode` `specify` MUST use that prompt plus an instruction that this run MUST NOT create children and MUST finish by clarifying the same card. The service MUST NEVER call a model. Success MUST return the board document after pending or attach. Start failure MUST follow living triage start-failure rules and MUST surface the diagnostic to the caller. Guest callers MUST NOT send prompt or model.

#### Scenario: Specify run sets pending and starts a session

- **WHEN** `POST /v1/triage/run` sends `{ boardSlug: 'default', cardId: 't', mode: 'specify' }` for a triage card with project `p1`
- **THEN** the card stays in `triage`, a session is started, and the service does not call a model

#### Scenario: Unset cap still allows a manual run

- **WHEN** `maxConcurrentRunning` is unset and the same valid specify body is posted
- **THEN** the manual run still starts and automatic claim remains off

#### Scenario: Second run while pending is rejected

- **WHEN** card `t` already has `triageAgentPending` true and `/v1/triage/run` is posted again
- **THEN** the response is 400 `Triage is already running: t` and no second session starts

#### Scenario: Non-triage card is rejected

- **WHEN** `/v1/triage/run` names a `todo` card
- **THEN** the response is 400 `Card is not in triage: <id>` and no session starts
