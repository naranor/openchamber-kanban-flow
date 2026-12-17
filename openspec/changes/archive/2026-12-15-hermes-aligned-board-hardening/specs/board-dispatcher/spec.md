## MODIFIED Requirements

### Requirement: Dispatcher service session start and failure park

For each claim candidate the service MUST use a two-phase claim: (1) under the catalog mutex, validate claim-eligible ready card, apply a domain claim that moves the card to `running` with an open attempt and **without** `assigneeSessionId`, (2) outside the mutex call `ServiceHost.sessions.start` with the frozen `PreparedClaim` prompt/model (same model mapping and guest bounds as today), (3) under the mutex attach `assigneeSessionId` when the card is still the claimed running card without a session; on attach success omit `dispatchFailureCount`. If start fails, under the mutex return the card to `ready`, close the open attempt as `abandoned` without summary when present, and apply failure-count / park rules below. If after start the card is no longer the claimed target, best-effort `sessions.stop` the orphan id (log stop failure; MUST NOT fail the pass) and MUST NOT increment failure count for a pure race skip.

Preflight (`validateCardReadyToStart`, WithPin prompt, model mapping, guest bounds) MUST match the living rules. Ready cards missing `assigneeProjectId` MUST fail preflight before claim. When `dispatchFailureLimit` is unset, start failures MUST leave `dispatchFailureCount` untouched/omitted. When the limit is set: pre-host, host, and attach-after-start failures MUST leave/return the card `ready`, increment `dispatchFailureCount`, and when count ≥ limit park via `blockCard` with `blockType: 'needs_input'` and reason equal to the last error text (destination always `blocked` per `block-unblock`). The same card MUST NOT be retried again inside the same pass after a failure. Host 429 / `ServiceHostError` MUST count as start failure with no silent retry. Successful attach MUST omit `dispatchFailureCount`. Unblock that returns a card to ready MUST omit `dispatchFailureCount` when present (B14).

#### Scenario: Successful claim starts session and clears failure count

- **WHEN** a ready assigned card is claimed and `sessions.start` returns a session id and attach succeeds
- **THEN** the card is `running` with that `assigneeSessionId`, run history has an open attempt, and `dispatchFailureCount` is omitted

#### Scenario: Successful two-phase claim attaches session and clears failure count

- **WHEN** a ready assigned card completes phase-1 claim without `assigneeSessionId`, then `sessions.start` returns a session id and attach succeeds
- **THEN** the card is `running` with that `assigneeSessionId`, run history has an open attempt, and `dispatchFailureCount` is omitted

#### Scenario: Host start failure increments and parks at limit

- **WHEN** `dispatchFailureLimit` is 2, the card already has `dispatchFailureCount` 1, and `sessions.start` fails after phase-1 claim
- **THEN** after rollback the card is parked via `blockCard` needs_input with the error as reason

#### Scenario: Without failure limit count is not written

- **WHEN** `dispatchFailureLimit` is unset and `sessions.start` fails after phase-1 claim
- **THEN** the card is `ready` without `assigneeSessionId` and `dispatchFailureCount` remains omitted

#### Scenario: Host start failure rolls claim back to ready

- **WHEN** after phase-1 claim `sessions.start` fails and `dispatchFailureLimit` is unset
- **THEN** the card is `ready` without `assigneeSessionId` and `dispatchFailureCount` remains omitted

#### Scenario: Race skip after host start does not increment

- **WHEN** after `sessions.start` returns, mutex revalidation finds `assigneeSessionId` already set or the card no longer claimable without being the attach target
- **THEN** the dispatcher skips attach for that card without incrementing `dispatchFailureCount`

#### Scenario: Race skip stops the orphan session

- **WHEN** after `sessions.start` returns, mutex revalidation finds the card missing or no longer the claim target
- **THEN** the dispatcher skips attach, logs the orphan `sessionId`, and best-effort calls `sessions.stop` for that id

#### Scenario: Race after start stops orphan session

- **WHEN** after `sessions.start` returns, mutex revalidation finds the card missing or no longer the claim target
- **THEN** the dispatcher skips attach, logs the orphan `sessionId`, and best-effort calls `sessions.stop` for that id

#### Scenario: Claim forwards card model

- **WHEN** a ready card has `model: 'm1'` and `modelProvider: 'p1'` and is claimed
- **THEN** `sessions.start` receives `model: 'p1/m1'` and the WithPin prompt

#### Scenario: Frozen pin after prepare

- **WHEN** `prepareNextClaim` freezes a prompt/model and the card’s pin is edited before `sessions.start`
- **THEN** the dispatcher still uses the frozen `PreparedClaim` values for that claim

#### Scenario: Unblock clears dispatch failure count

- **WHEN** a ready card after unblock still had `dispatchFailureCount: 2` before the unblock command completed
- **THEN** the stored card omits `dispatchFailureCount`

### Requirement: Dispatcher wake tick coalesce and mutex split

The service MUST enqueue a **claim** pass after successful mutating applies that change readiness or running capacity: create into ready; set/clear assignee on ready; `updateCard` that changes priority on a ready card; move/cascades; session attach / start; complete; block; unblock; `linkCardParent`/`unlinkCardParent`; `requestReview`; `approveReview`; `rejectReview`; dispatcher settings; schedule; triage composites that change columns. Heartbeat MUST NOT enqueue a dispatcher pass. Comment-only and other board-deep-equal applies MUST NOT enqueue. Pending passes MUST coalesce to at most one per `boardSlug` per wave. Catalog mutex MUST cover document read/write/apply only; `sessions.start` and other host waits for claim MUST run outside the mutex.

`POST /v1/dispatcher/tick` MUST require Bearer auth like other routes, accept optional `{ boardSlug? }`, run claim for one non-archived board or every non-archived catalog entry, and use the same missing-document / unknown-or-archived slug errors as `GET /v1/document`. Successful `restoreBoard` MUST enqueue claim for that slug. Service start MUST enqueue one claim pass per non-archived board. Verify MUST cover tick and post-apply wakes and MUST NOT require unattended idle TTL without an approved `service.schedule`.

#### Scenario: Heartbeat enqueues stale-only

- **WHEN** `heartbeatCard` apply succeeds while capacity remains for another ready card
- **THEN** no dispatcher pass is enqueued from that heartbeat alone

#### Scenario: Heartbeat does not wake dispatcher

- **WHEN** `heartbeatCard` apply succeeds while capacity remains for another ready card
- **THEN** no dispatcher pass is enqueued from that heartbeat alone

#### Scenario: Coalesce upgrades stale-only to claim+stale

- **WHEN** a heartbeat wake and a complete claim wake are pending for the same slug in one wave
- **THEN** a single claim pass runs (no stale-only mode)

#### Scenario: Tick without slug walks active boards

- **WHEN** `POST /v1/dispatcher/tick` is called with `{}` and the catalog has an archived board and an active board
- **THEN** only the active board receives a claim pass

#### Scenario: Comment apply does not wake dispatcher

- **WHEN** `addComment` succeeds
- **THEN** no dispatcher pass is enqueued

#### Scenario: Host 429 counts as start failure

- **WHEN** `dispatchFailureLimit` is set and `sessions.start` fails with 429 after phase-1 claim
- **THEN** the card returns to `ready`, `dispatchFailureCount` increments, and the same card is not retried again in that pass

#### Scenario: Service start enqueues claim

- **WHEN** the service finishes catalog open on start with one active board that has a ready eligible card
- **THEN** a claim pass runs for that board without waiting for a guest apply

### Requirement: Empty dispatcher fields mean unset

Empty string drafts for `maxConcurrentRunning`, `maxConcurrentRunningPerProject`, `dispatchFailureLimit`, `waitingInputPollSeconds`, `idleTicksBeforeReview`, and `hostCallTimeoutMs` MUST mean unset (omit key). `nudgeMaxAttempts` MUST persist as a positive integer and MUST default to `5` when creating a new board document that has never set the key (owner-approved default); clearing the field in settings MUST set the key to `5` rather than omit, unless the settings UI exposes an explicit clear that restores the approved default `5`. Empty drafts MUST NOT invent other numeric defaults. Each dispatcher number field MUST show a visible hint that an empty value leaves that setting unset. `claimTtlMs` MUST NOT appear in settings UI or patches.

#### Scenario: Empty global cap saves unset

- **WHEN** the user clears Max concurrent running and saves
- **THEN** the apply sends null for that key and the board omits `maxConcurrentRunning`

#### Scenario: Hint is visible

- **WHEN** Board settings is open
- **THEN** each dispatcher number field shows a visible hint that empty means unset

#### Scenario: Empty failure limit stays unset

- **WHEN** the user saves dispatcher settings with an empty `dispatchFailureLimit` draft
- **THEN** the board omits `dispatchFailureLimit`

#### Scenario: New board gets nudge default five

- **WHEN** a new board is created without an explicit `nudgeMaxAttempts` patch
- **THEN** the stored board has `nudgeMaxAttempts: 5`

### Requirement: Swarm template wakes claim and stale

`wakeModeAfterApply('applySwarmTemplate', before, after)` MUST enqueue a **claim** pass when any newly created task (id absent from `before`) has `columnId === 'ready'`. Otherwise it MUST enqueue neither pass for that type when no such ready card was created. Wording “stale” in this requirement’s title is historical; behavior MUST NOT invoke lease release.

#### Scenario: Successful swarm wakes dispatcher

- **WHEN** `applySwarmTemplate` creates workers in `ready`
- **THEN** a claim pass is enqueued for that board

#### Scenario: Wake enumeration lists applySwarmTemplate

- **WHEN** dispatcher wake enumeration docs / matrix are inspected
- **THEN** they list `applySwarmTemplate` with the newly-created-ready predicate above

#### Scenario: No new ready cards yields no swarm wake

- **WHEN** `wakeModeAfterApply('applySwarmTemplate', before, after)` is evaluated and `after` has no newly created `ready` tasks relative to `before`
- **THEN** the result is `undefined`

#### Scenario: Swarm expand wakes claim

- **WHEN** `applySwarmTemplate` creates ready children
- **THEN** a claim pass is enqueued for that board

## REMOVED Requirements

### Requirement: Claim TTL stale release

**Reason:** Owner decision 12 removes the entire lease mechanism.

**Migration:** Delete `claimTtlMs`, `releaseStaleClaims` / `releaseStaleDispatchClaim` command paths, lease clock based on heartbeat, and UI fields. Parser accepts legacy `claimTtlMs` on load and drops it on serialize. Running cards are no longer reclaimed by timer.

## ADDED Requirements

### Requirement: Leave-running clears assigneeSessionId for redispatch

Any domain or service path that moves a card out of `running` except `blockAwaitingInput` (and the matching resume that returns to the same session) MUST omit `assigneeSessionId`. Reject review, unblock-after-failure paths that land in `ready`, raw move out of `running`, `requestReview`, typed `blockCard`, and `completeCard` from `running` MUST clear the session id so a later ready card can be claimed. The service SHOULD best-effort `sessions.stop` the prior id when clearing outside awaiting-input (stop failure logged; MUST NOT fail the user command).

#### Scenario: Reject to ready allows redispatch

- **WHEN** a card leaves `running` for `review` then is rejected to `ready`
- **THEN** the ready card omits `assigneeSessionId` and a later claim pass may start a new session

#### Scenario: Awaiting-input keeps session

- **WHEN** `blockAwaitingInput` moves a running card to blocked
- **THEN** `assigneeSessionId` is preserved