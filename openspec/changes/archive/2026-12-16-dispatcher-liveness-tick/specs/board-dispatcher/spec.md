## ADDED Requirements

### Requirement: Orphan running cards return to ready

A card in `running` is an orphan when `assigneeSessionId` is omitted, or when `sessions.status` for that id rejects with `ServiceHostError` and `status === 404`. The service MUST NOT treat `idle`, `busy`, `waiting`, or any other rejection as gone. It MUST NOT compare `updatedAtIso`, attempt age, or any other timestamp.

`reclaimOrphanRunning` MUST set `columnId` to `ready`, omit `assigneeSessionId`, and when an open run attempt exists close it as `abandoned` with no summary. It MUST append `card.run_ended` with `outcome: 'abandoned'` when it closes an attempt, and `card.moved` from `running` to `ready`.

Every claim pass MUST reclaim no-session orphans before `prepareNextClaim`, except card ids the service has recorded as in-flight between phase-1 claim and attach or start-failure handling. Service start MUST also reclaim 404 orphans before the startup claim passes. Each poller tick MUST reclaim 404 orphans for that board before it enqueues the claim pass. A reclaimed card whose failure count does not park it MUST be eligible for claim in that same pass. A card parked at `dispatchFailureLimit` MUST NOT be claimed in that pass. A `triage` card with `triageAgentPending` is not an orphan `running` card.

#### Scenario: Crash between claim and attach returns to ready and starts

- **WHEN** `dispatchFailureLimit` is unset, `maxConcurrentRunning` is set, a card is `running` with an open attempt and no `assigneeSessionId`, and the service starts
- **THEN** the card is claimed again and ends `running` with a new `assigneeSessionId`

#### Scenario: In-flight phase-1 claim is not reclaimed

- **WHEN** a claim pass has written phase 1 for a card and `sessions.start` has not finished
- **THEN** a concurrent reclaim leaves that card `running` without `assigneeSessionId`

#### Scenario: Host 404 reclaims and a busy session does not

- **WHEN** one `running` card's `sessions.status` rejects with `ServiceHostError.status === 404` and another returns `busy`
- **THEN** only the 404 card is reclaimed to `ready` and the busy card stays `running` with its session

#### Scenario: Non-404 status errors do not reclaim

- **WHEN** `sessions.status` rejects with `ServiceHostError.status === 0` for a `running` card
- **THEN** the card stays `running` and the error is logged

### Requirement: Unified dispatch failure counter

Start failure, a `running` `turn-failed` after `nudgeMaxAttempts` is exhausted, a `triage` `turn-failed`, and orphan reclaim MUST share `dispatchFailureCount` and `dispatchFailureLimit`. Empty-reply blocks and open-parent blocks MUST NOT increment the count. Triage `turn-finished` MUST NOT increment the count.

When `dispatchFailureLimit` is unset, those paths MUST leave `dispatchFailureCount` omitted. A start failure and an orphan reclaim then leave the card `ready`. A `running` `turn-failed` then still applies `blockCard`. A `triage` `turn-failed` then stays in `triage`.

A later successful dispatcher attach MUST keep `dispatchFailureCount`. Unblock that returns a card to `ready` MUST still omit it.

When the limit is set, the service MUST increment `dispatchFailureCount` by one. If the new count is below the limit, a `running` card stays `ready` with the session omitted and a `triage` card stays in `triage` with the session omitted. If the new count is greater than or equal to the limit, the service MUST `blockCard` with `blockType: 'needs_input'` and the failure reason, and MUST NOT claim that card in the same pass. Orphan reasons MUST be `Running card has no session` when the session id was omitted and `Host session is gone` when status was 404. Start-failure and turn-failure reasons stay the texts those paths already use. Unblock that returns a card to `ready` MUST still omit `dispatchFailureCount`.

#### Scenario: Turn failures share the limit and end blocked

- **WHEN** `dispatchFailureLimit` is 2, session control is absent so no nudge is sent, and a `running` card receives two `turn-failed` events with `error: { type: 'ProviderError', message: 'rate limited' }` on successive attempts with no unblock between them
- **THEN** the card is `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent turn failed: ProviderError: rate limited'`

#### Scenario: Under the limit a turn failure returns to ready

- **WHEN** `dispatchFailureLimit` is 2, session control is absent, the card has no `dispatchFailureCount`, and one `turn-failed` arrives
- **THEN** the card is `ready`, `dispatchFailureCount` is 1, and `assigneeSessionId` is omitted

#### Scenario: Unset limit does not write a count on reclaim

- **WHEN** `dispatchFailureLimit` is unset and a `running` card with no session is reclaimed
- **THEN** the card is `ready` and `dispatchFailureCount` is omitted

#### Scenario: Reclaim at the limit blocks instead of starting

- **WHEN** `dispatchFailureLimit` is 1 and a `running` card with no session is reclaimed
- **THEN** the card is `blocked` with `blockReason: 'Running card has no session'` and no session is started for it

## MODIFIED Requirements

### Requirement: Dispatcher wake tick coalesce and mutex split

The service MUST enqueue a **claim** pass after successful mutating applies that change readiness or running capacity: create into ready; set/clear assignee on ready; `updateCard` that changes priority on a ready card; move/cascades; session attach / start; complete; block; unblock; `linkCardParent`/`unlinkCardParent`; `requestReview`; `approveReview`; `rejectReview`; dispatcher settings; schedule; triage composites that change columns. Heartbeat MUST NOT enqueue a dispatcher pass. Comment-only and other board-deep-equal applies MUST NOT enqueue. Pending passes MUST coalesce to at most one per `boardSlug` per wave. Catalog mutex MUST cover document read/write/apply only; `sessions.start` and other host waits for claim MUST run outside the mutex.

`POST /v1/dispatcher/tick` MUST require Bearer auth like other routes, accept optional `{ boardSlug? }`, run claim for one non-archived board or every non-archived catalog entry, and use the same missing-document / unknown-or-archived slug errors as `GET /v1/document`. Successful `restoreBoard` MUST enqueue claim for that slug. Service start MUST enqueue one claim pass per non-archived board. When `waitingInputPollSeconds` is a positive integer, each tick of that board's existing poller MUST enqueue one claim pass and MUST NOT arm a second timer. When `waitingInputPollSeconds` is unset, the service MUST NOT enqueue a periodic claim pass. The service MUST NOT declare `contributes.schedule` and MUST NOT add a new interval setting. A ready card with `scheduledAtIso <= nowIso` MUST be claimable on that periodic pass with no other wake.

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

#### Scenario: Past schedule starts on the poller tick alone

- **WHEN** `waitingInputPollSeconds` is set, a ready card has `scheduledAtIso` already `<= nowIso`, and no apply or HTTP tick runs
- **THEN** the next poller tick claims that card

#### Scenario: Unset poll interval enqueues no periodic pass

- **WHEN** `waitingInputPollSeconds` is unset and a ready card's `scheduledAtIso` is already past
- **THEN** no timer is armed and the card is not claimed until some other wake

### Requirement: Dispatch idle reasons

The domain MUST export `explainDispatchIdle(board, nowIso)`. The result MUST list only these reasons. When `maxConcurrentRunning` is unset, the first reason MUST be `{ code: 'dispatcher_off', message: 'Dispatcher is off: maxConcurrentRunning is unset' }` with no `cardId`, including when there are no `ready` cards. When `dispatchFailureLimit` is unset, the next board-level reason MUST be `{ code: 'failure_limit_unset', message: 'limit unset' }` with no `cardId`. When `dispatchFailureLimit` is set, that reason MUST be absent. Each `ready` card, in `cardsInColumn` order, MUST then contribute, in this order, only the reasons that apply: `missing_project` with message `Project is required to start` when the card has no project and `defaultProjectId` is unset; `open_parent` with the same message `validateCardReadyToStart` throws for open parents; `future_schedule` with message `Scheduled start is in the future` when `scheduledAtIso > nowIso`. A ready card that the default project would fill MUST NOT receive `missing_project`. No reason MAY name a full cap. `failure_limit_unset` MUST NOT by itself stop a claim pass. The board UI MUST render `section.board-dispatch-idle` outside the settings dialog when the list is non-empty, one line per reason, and MUST omit that section when the list is empty. `GET /v1/boards/:slug/dispatch-idle` MUST require bearer auth, MUST use the service clock as `nowIso`, MUST return `200` `{ reasons }` for an active board, and MUST use the same unknown-or-archived slug error as `GET /v1/document`.

#### Scenario: Unset cap is the dispatcher-off reason

- **WHEN** `explainDispatchIdle` runs for a board with no `maxConcurrentRunning`
- **THEN** the reasons include `dispatcher_off` and message `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Missing project is reported only without a default

- **WHEN** a `ready` card has no project and `defaultProjectId` is unset
- **THEN** the reasons include that card id with `missing_project` and message `Project is required to start`

#### Scenario: Default project suppresses the missing-project reason

- **WHEN** a `ready` card has no project, `defaultProjectId` is `p1`, and `maxConcurrentRunning` is `1`
- **THEN** the reasons do not include `missing_project` for that card

#### Scenario: Open parent and future schedule are reported

- **WHEN** one `ready` card has an open parent and another has `scheduledAtIso` after `nowIso`
- **THEN** the reasons include `open_parent` for the first and `future_schedule` with message `Scheduled start is in the future` for the second

#### Scenario: Board shows the idle section

- **WHEN** the board is painted and `maxConcurrentRunning` is unset
- **THEN** `section.board-dispatch-idle` is in the document outside the settings dialog and its text includes `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Unset failure limit shows the warning

- **WHEN** `dispatchFailureLimit` is omitted
- **THEN** `explainDispatchIdle` includes `failure_limit_unset` with message `limit unset` and no `cardId`, and the painted idle section includes `limit unset`

#### Scenario: A set failure limit omits the warning

- **WHEN** `dispatchFailureLimit` is `2` and `maxConcurrentRunning` is `1` and no ready card has an idle reason
- **THEN** `explainDispatchIdle` does not include `failure_limit_unset` and the idle section is omitted
