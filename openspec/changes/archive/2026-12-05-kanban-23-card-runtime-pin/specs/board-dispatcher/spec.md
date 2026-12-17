## MODIFIED Requirements

### Requirement: Dispatcher service session start and failure park

For each claim candidate the service MUST: (1) `validateCardReadyToStart`, (2) build prompt via `buildSessionStartPromptWithPin`, (3) resolve optional start `model` from the card (`modelProvider`+`model` → `` `${modelProvider}/${model}` ``; model only → as-is; absent → omit; never invent a default; never set `variant`/`agent`), (4) freeze `{ cardId, projectId, title, prompt, model? }` on `PreparedClaim` from that snapshot and MUST NOT re-read pin after prepare, (5) enforce the same `GUEST_ATTACH_*` / `validateStartSessionInput` upper bounds used by guest Start on the WithPin prompt and SDK model trim/max 256 when `model` is set (MUST NOT rely on larger `SERVICE_PROMPT_MAX` alone), (6) call `ServiceHost.sessions.start({ prompt, projectId, title, model? })` outside the catalog mutex (omit `model` when unset), (7) re-validate under the mutex and skip without incrementing failure count when the card is no longer ready, no longer claim-eligible, has an open run attempt, or already has `assigneeSessionId` (when skipping after a returned `sessionId`, error/log content MUST name the orphan `sessionId` and `directory` when present; MUST NOT call `sessions.stop`), else (8) `applyBoardCommand` `startCardSession` with the returned `sessionId`. Ready cards missing `assigneeProjectId` MUST fail preflight before `sessions.start` (increment only when `dispatchFailureLimit` is set).

Successful `startCardSession` (dispatcher or manual) MUST omit `dispatchFailureCount`. When `dispatchFailureLimit` is unset, start failures MUST leave `dispatchFailureCount` untouched/omitted. When the limit is set: pre-host, host, and apply-after-start failures MUST leave the card `ready`, increment `dispatchFailureCount`, and when count ≥ limit park via `blockCard` with `blockType: 'needs_input'` and reason equal to the last error text (destination `blocked` or `triage` per `block-unblock`). Apply-after-start failure MUST include orphan `sessionId` (and `directory` when present) in the error content. The same card MUST NOT be retried again inside the same pass after a failure. Host 429 / `ServiceHostError` MUST count as start failure with no silent retry.

SDK `ServiceSessionStart` has no `worktree` flag; queue “like Start” MUST mean shared domain gates, WithPin prompt, identical model mapping, and `startCardSession` outcome.

#### Scenario: Successful claim starts session and clears failure count

- **WHEN** a ready assigned card is claimed and `sessions.start` returns a session id and apply succeeds
- **THEN** the card is `running` with that `assigneeSessionId`, run history opens an attempt, and `dispatchFailureCount` is omitted

#### Scenario: Host start failure increments and parks at limit

- **WHEN** `dispatchFailureLimit` is 2, the card already has `dispatchFailureCount` 1, and `sessions.start` fails
- **THEN** after the failure the card is parked via `blockCard` needs_input with the error as reason

#### Scenario: Without failure limit count is not written

- **WHEN** `dispatchFailureLimit` is unset and `sessions.start` fails
- **THEN** the card stays `ready` and `dispatchFailureCount` remains omitted

#### Scenario: Race skip after host start does not increment

- **WHEN** after `sessions.start` returns, mutex revalidation finds `assigneeSessionId` already set
- **THEN** the dispatcher skips apply for that card without incrementing `dispatchFailureCount`

#### Scenario: Claim forwards card model

- **WHEN** a ready card has `model: 'm1'` and `modelProvider: 'p1'` and is claimed
- **THEN** `sessions.start` receives `model: 'p1/m1'` and the WithPin prompt

#### Scenario: Frozen pin after prepare

- **WHEN** `prepareNextClaim` freezes a prompt/model and the card’s pin is edited before `sessions.start`
- **THEN** the dispatcher still uses the frozen `PreparedClaim` values for that claim
