## ADDED Requirements

### Requirement: Dispatcher claim selection ordering and caps

The domain and service dispatcher MUST select claim candidates from unfiltered `board.tasks` (never filter helpers) where `columnId === 'ready'`, `openParentsOf(board, id).length === 0`, and (`scheduledAtIso` is absent OR `scheduledAtIso <= nowIso`). Candidate order MUST match `compareCards` / `cardsInColumn(board, 'ready')` among those eligibles (lower numeric priority first; missing priority after numbered; then older `createdAtIso`).

Claiming MUST run only when `BoardState.maxConcurrentRunning` is a positive integer. When it is unset, the claim loop MUST start zero sessions (stale-release MAY still run). When `maxConcurrentRunningPerProject` is unset, only the global cap applies. When only the per-project cap is set and global is unset, claiming MUST NOT start sessions. While claiming, both caps that are set MUST be enforced together: `running` count board-wide and per `assigneeProjectId`. Lowering either cap MUST NOT stop already `running` sessions.

#### Scenario: Orders ready by priority then age with closed parents

- **WHEN** a claim pass runs with `maxConcurrentRunning` set and three ready cards where one has an open parent, one has higher priority, and one is older with equal priority
- **THEN** the open-parent card is skipped, and among the two eligible the smaller numeric `priority` is claimed first, then the older equal-priority card

#### Scenario: Unset global cap claims nothing

- **WHEN** `maxConcurrentRunning` is unset even if `maxConcurrentRunningPerProject` is set
- **THEN** the claim loop starts zero sessions

#### Scenario: Future scheduledAtIso is skipped

- **WHEN** a ready eligible card has `scheduledAtIso` after `nowIso`
- **THEN** it is not claimed on that pass

#### Scenario: Lowering cap leaves running sessions

- **WHEN** `maxConcurrentRunning` is lowered below the current running count
- **THEN** already running cards stay running and no new claims occur until capacity frees

---

### Requirement: Dispatcher service session start and failure park

For each claim candidate the service MUST: (1) `validateCardReadyToStart`, (2) `buildSessionStartPrompt`, (3) enforce the same `GUEST_ATTACH_*` / `validateStartSessionInput` upper bounds used by guest Start (MUST NOT rely on larger `SERVICE_PROMPT_MAX` alone), (4) call `ServiceHost.sessions.start({ prompt, projectId, title })` outside the catalog mutex, (5) re-validate under the mutex and skip without incrementing failure count when the card is no longer ready, no longer claim-eligible, has an open run attempt, or already has `assigneeSessionId` (when skipping after a returned `sessionId`, error/log content MUST name the orphan `sessionId` and `directory` when present; MUST NOT call `sessions.stop`), else (6) `applyBoardCommand` `startCardSession` with the returned `sessionId`. Ready cards missing `assigneeProjectId` MUST fail preflight before `sessions.start` (increment only when `dispatchFailureLimit` is set).

Successful `startCardSession` (dispatcher or manual) MUST omit `dispatchFailureCount`. When `dispatchFailureLimit` is unset, start failures MUST leave `dispatchFailureCount` untouched/omitted. When the limit is set: pre-host, host, and apply-after-start failures MUST leave the card `ready`, increment `dispatchFailureCount`, and when count ≥ limit park via `blockCard` with `blockType: 'needs_input'` and reason equal to the last error text (destination `blocked` or `triage` per `block-unblock`). Apply-after-start failure MUST include orphan `sessionId` (and `directory` when present) in the error content. The same card MUST NOT be retried again inside the same pass after a failure. Host 429 / `ServiceHostError` MUST count as start failure with no silent retry.

SDK `ServiceSessionStart` has no `worktree` flag; queue “like Start” MUST mean shared domain gates, prompt, and `startCardSession` outcome.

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

---

### Requirement: Claim TTL stale release

When `claimTtlMs` is set, a dispatcher pass MUST release each `running` card whose lease age exceeds `claimTtlMs`. Lease clock MUST be: latest `card.heartbeat` event timestamp with `timestamp >= openAttempt.startedAtIso` when an open attempt exists; else that `startedAtIso`; when no open attempt exists, `card.updatedAtIso`. Release MUST use domain `releaseStaleDispatchClaim`: close open attempt as `abandoned` with no `summary` when present (no synthetic row when absent); move to `ready`; omit `assigneeSessionId`; preserve `assigneeProjectId`; MUST NOT increment `dispatchFailureCount`; MUST NOT call host `sessions.stop`. When `claimTtlMs` is unset, stale-release MUST be a no-op.

#### Scenario: Heartbeat refreshes lease

- **WHEN** `claimTtlMs` is set, a running card’s attempt started earlier than the TTL window, and a newer `card.heartbeat` exists inside the window
- **THEN** stale-release does not move the card

#### Scenario: Stale returns ready without failure increment

- **WHEN** lease age exceeds `claimTtlMs`
- **THEN** the card is `ready` without `assigneeSessionId`, any open attempt is `abandoned` without summary, and `dispatchFailureCount` is unchanged

---

### Requirement: Dispatcher wake tick coalesce and mutex split

The service MUST enqueue a **claim+stale** pass after successful mutating applies that change readiness or running capacity: create into ready; set/clear assignee on ready; `updateCard` that changes priority on a ready card; move/cascades; `startCardSession`; complete; block; unblock; `linkCardParent`/`unlinkCardParent`; `requestReview`; `returnFromReview`; dispatcher settings; schedule; triage composites that change columns. It MUST enqueue a **stale-only** pass after `heartbeatCard`. Comment-only and other board-deep-equal applies MUST NOT enqueue. Pending passes MUST coalesce to at most one per `boardSlug` per wave. If any enqueued mode in the wave is `claim+stale`, the coalesced mode MUST be `claim+stale`; otherwise `stale-only`. Catalog mutex MUST cover document read/write/apply only; `sessions.start` MUST run outside the mutex.

`POST /v1/dispatcher/tick` MUST require Bearer auth like other routes, accept optional `{ boardSlug? }`, run claim+stale for one non-archived board or every non-archived catalog entry, and use the same missing-document / unknown-or-archived slug errors as `GET /v1/document`. Successful `restoreBoard` MUST enqueue claim+stale for that slug. Verify MUST cover tick and post-apply wakes and MUST NOT require unattended idle TTL without an approved `service.schedule`.

#### Scenario: Heartbeat enqueues stale-only

- **WHEN** `heartbeatCard` apply succeeds while capacity remains for another ready card
- **THEN** a stale-only pass runs and no new claim starts from that heartbeat wake alone

#### Scenario: Coalesce upgrades stale-only to claim+stale

- **WHEN** a heartbeat stale-only wake and a complete claim+stale wake are pending for the same slug in one wave
- **THEN** a single `claim+stale` pass runs

#### Scenario: Tick without slug walks active boards

- **WHEN** `POST /v1/dispatcher/tick` is called with `{}` and the catalog has an archived board and an active board
- **THEN** only the active board receives a pass

#### Scenario: Comment apply does not wake dispatcher

- **WHEN** `addComment` succeeds
- **THEN** no dispatcher pass is enqueued

#### Scenario: Host 429 counts as start failure

- **WHEN** `dispatchFailureLimit` is set and `sessions.start` fails with 429
- **THEN** the card stays `ready`, `dispatchFailureCount` increments, and the same card is not retried again in that pass
