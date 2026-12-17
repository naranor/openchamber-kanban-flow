# board-dispatcher Specification

## Purpose

Dispatcher freezes WithPin prompt and model at prepare and passes mapped model into service `sessions.start`. Claim+stale / stale-only passes use board-set concurrency and claim TTL without invented numeric defaults or `service.schedule` cron.

## Requirements

### Requirement: Dispatcher claim selection ordering and caps

The domain and service dispatcher MUST select claim candidates from unfiltered `board.tasks` (never filter helpers) where `columnId === 'ready'` and (`scheduledAtIso` is absent OR `scheduledAtIso <= nowIso`). Candidate order MUST match `compareCards` / `cardsInColumn(board, 'ready')` among those eligibles (lower numeric priority first; missing priority after numbered; then older `createdAtIso`). Parent openness MUST NOT filter candidates.

Claiming MUST run only when `BoardState.maxConcurrentRunning` is a positive integer. When it is unset, the claim loop MUST start zero sessions (stale-release MAY still run). When `maxConcurrentRunningPerProject` is unset, only the global cap applies. When only the per-project cap is set and global is unset, claiming MUST NOT start sessions. While claiming, both caps that are set MUST be enforced together: `running` count board-wide and per `assigneeProjectId`. Lowering either cap MUST NOT stop already `running` sessions.

#### Scenario: Orders ready by priority then age

- **WHEN** a claim pass runs with `maxConcurrentRunning` set and three ready cards where one has an open parent, one has higher priority, and one is older with equal priority
- **THEN** the open-parent card is eligible like any other ready card, the smaller numeric `priority` is claimed first among passing preflight, then the older equal-priority card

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

For each claim candidate the service MUST use a two-phase claim: (1) under the catalog mutex, validate claim-eligible ready card, apply a domain claim that moves the card to `running` with an open attempt and **without** `assigneeSessionId`, (2) outside the mutex call `ServiceHost.sessions.start` with the frozen `PreparedClaim` prompt/model (same model mapping and guest bounds as today), (3) under the mutex attach `assigneeSessionId` when the card is still the claimed running card without a session; on attach success keep `dispatchFailureCount`. If start fails, under the mutex return the card to `ready`, close the open attempt as `abandoned` without summary when present, and apply failure-count / park rules below. If after start the card is no longer the claimed target, best-effort `sessions.stop` the orphan id (log stop failure; MUST NOT fail the pass) and MUST NOT increment failure count for a pure race skip.

Preflight (`validateCardReadyToStart`, WithPin prompt, model mapping, guest bounds) MUST match the living rules. Ready cards missing `assigneeProjectId` MUST fail preflight before claim. When `dispatchFailureLimit` is unset, start failures MUST leave `dispatchFailureCount` untouched/omitted. When the limit is set: pre-host, host, and attach-after-start failures MUST leave/return the card `ready`, increment `dispatchFailureCount`, and when count ≥ limit park via `blockCard` with `blockType: 'needs_input'` and reason equal to the last error text (destination always `blocked` per `block-unblock`). The same card MUST NOT be retried again inside the same pass after a failure. Host 429 / `ServiceHostError` MUST count as start failure with no silent retry. Successful attach MUST keep `dispatchFailureCount`. Unblock that returns a card to ready MUST omit `dispatchFailureCount` when present (B14).

#### Scenario: Successful claim starts session and keeps failure count

- **WHEN** a ready assigned card is claimed and `sessions.start` returns a session id and attach succeeds
- **THEN** the card is `running` with that `assigneeSessionId`, run history has an open attempt, and an existing `dispatchFailureCount` is kept

#### Scenario: Successful two-phase claim attaches session and keeps failure count

- **WHEN** a ready assigned card completes phase-1 claim without `assigneeSessionId`, then `sessions.start` returns a session id and attach succeeds
- **THEN** the card is `running` with that `assigneeSessionId`, run history has an open attempt, and an existing `dispatchFailureCount` is kept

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

### Requirement: readyEligible and runningCount for wake

For wake evaluation after apply, `readyEligible(board)` MUST equal the count of cards with `columnId === 'ready'`. `runningCount(board)` MUST equal the count of cards with `columnId === 'running'`.

#### Scenario: Ready card with open parent counts toward readyEligible

- **WHEN** a card is in `ready` with an open direct parent
- **THEN** it increments `readyEligible`

---

### Requirement: wakeModeAfterApply for deleteCard

`wakeModeAfterApply('deleteCard', before, after)` and `wakeModeAfterApply('deleteCards', before, after)` MUST enqueue claim+stale iff `readyEligible(before) !== readyEligible(after)` OR `runningCount(before) !== runningCount(after)`; otherwise MUST enqueue neither pass. Wake enumeration docs MUST list both `deleteCard` and `deleteCards` with this predicate.

#### Scenario: Delete running card wakes dispatcher

- **WHEN** `deleteCard` removes a `running` card and `runningCount` decreases
- **THEN** claim+stale is enqueued after persist

#### Scenario: Delete inert archived with no count change does not wake

- **WHEN** `deleteCard` removes an `archived` card and both `readyEligible` and `runningCount` are unchanged
- **THEN** no dispatcher pass is enqueued

#### Scenario: Delete that changes readyEligible wakes

- **WHEN** `deleteCard` removes a `ready` card and `readyEligible` decreases
- **THEN** claim+stale is enqueued after persist

#### Scenario: Batch delete wakes once

- **WHEN** `deleteCards` removes several cards and `runningCount` or `readyEligible` changes
- **THEN** at most one claim+stale wake is enqueued for that apply

### Requirement: Attachment apply types do not wake dispatcher

`wakeModeAfterApply` for `setMaxAttachmentBytes` and for `removeCardAttachment` MUST enqueue neither claim nor stale passes. Attachment HTTP POST MUST NOT enqueue dispatcher passes. Attachment catalog RMW MUST still share the living service `enqueue` mutex with dispatcher ticks so concurrent catalog writes stay serialized.

#### Scenario: setMaxAttachmentBytes wakes neither

- **WHEN** `setMaxAttachmentBytes` successfully updates a board
- **THEN** no claim or stale dispatcher pass is enqueued for that apply

#### Scenario: removeCardAttachment wakes neither

- **WHEN** `removeCardAttachment` succeeds
- **THEN** no claim or stale dispatcher pass is enqueued for that apply

### Requirement: Replay createCard does not wake dispatcher

`wakeModeAfterApply` for a mutating first `createCard` that inserts a new card into `ready` MUST continue to enqueue claim+stale per living create-into-ready rules. A keyed create **replay** (early no-write return) MUST enqueue neither claim nor stale passes, including when the existing card is already in `ready` and the request `columnId` is `ready`.

#### Scenario: First ready create still wakes

- **WHEN** a first (non-replay) create inserts a new card into `ready`
- **THEN** claim+stale is enqueued after persist

#### Scenario: Replay of ready card wakes neither

- **WHEN** key `k1` already maps to a card in `ready` and a keyed replay create requests `columnId: "ready"`
- **THEN** no claim or stale dispatcher pass is enqueued for that apply

### Requirement: Goal continue is not a dispatcher claim

Under-budget goal continue MUST use `sessions.send` on the existing session and MUST NOT call `startCardSession`, open a new run attempt, or take a new claim. Judge/limit `blockCard` from `applyGoalJudge` MUST wake `claim+stale`. `recordGoalJudgePending`, `clearGoalJudgePending`, `retryGoalContinue`, match, and under-budget continue MUST NOT wake claim. Goal cards MUST NOT be exempt from stale claim TTL. Lowering `maxConcurrentRunning` MUST NOT stop already-running goal sessions. Goal mutations MUST preserve pin fields on the card.

#### Scenario: Continue does not start a new session

- **WHEN** `applyGoalJudge` continues under budget
- **THEN** `sessions.send` is used and `sessions.start` / `startCardSession` are not called for that continue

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

### Requirement: Dispatcher settings UI lives in board-settings dialog

Guest presentation of dispatcher fields and Save MUST follow `surface-form-chrome` and the modified `board-filters` dispatcher strip: mount only inside `dialog.board-settings-dialog`. Domain and wire `setBoardDispatcherSettings` MUST keep the living numeric patch semantics and MUST also accept optional `defaultProjectId` as specified by the board default project requirement. The Default project control MUST be mounted inside that same dispatcher section.

#### Scenario: No in-flow dispatcher strip

- **WHEN** the board paints with settings dialog closed
- **THEN** `section.board-dispatcher-settings` is absent from the document flow above `.board-columns`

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
---

### Requirement: Dispatcher errors use visible labels

Validation messages for dispatcher fields MUST name the visible label. The labels MUST stay `Max concurrent running`, `Max concurrent per project`, `Dispatch failure limit`, `Claim hold time (milliseconds)`, and `Max attachment size (bytes)`. The message MUST NOT use the camelCase property id as the human text. The error MUST follow the `surface-form-chrome` alert and invalid-field pattern.

#### Scenario: Bad integer names the label

- **WHEN** the user enters `abc` in Max concurrent running and saves
- **THEN** the error text includes `Max concurrent running` and does not include `maxConcurrentRunning`

---

### Requirement: Settings Cancel drops dispatcher drafts

Cancel and backdrop close of the board-settings dialog MUST close it without calling `setBoardDispatcherSettings` and MUST discard unsaved dispatcher drafts. The next open MUST show the saved board values. While a save is in flight, Cancel MUST stay enabled. A result from a cancelled save generation MUST NOT write those drafts back or reopen the dialog.

#### Scenario: Cancel restores saved values

- **WHEN** the user edits Claim hold time, presses Cancel, and opens Board settings again
- **THEN** the field shows the saved board value and no settings apply ran

#### Scenario: Cancel during save ignores the stale result

- **WHEN** Save is in flight and the user presses Cancel before it settles
- **THEN** the dialog closes and the later response does not change the discarded draft

### Requirement: Dispatcher fields group with unit helpers

Inside Board settings, dispatcher fields MUST be visually grouped (concurrency caps together; claim hold; attachment size) and MUST show units in the label or an adjacent helper (milliseconds, bytes) without inventing default numeric values. Empty MUST continue to mean unset per living rules. Helper note text MUST use `var(--oc-muted)` (not `--oc-muted-fg`).

#### Scenario: Claim hold shows milliseconds

- **WHEN** Board settings is open
- **THEN** the claim hold field label or helper includes milliseconds

#### Scenario: Note uses muted token

- **WHEN** `panel/style.css` styles `.board-dispatcher-settings-note`
- **THEN** it uses `var(--oc-muted)` and does not reference `--oc-muted-fg`

### Requirement: Service session-event moves wake claim and stale

After a successful write of a `requestReview` or `blockCard` applied by the `session-turn-review` route, the service MUST schedule a dispatcher pass for that board slug using `wakeModeAfterApply(type, before, after)` with `type` the command actually applied. For both `requestReview` and `blockCard` `wakeModeAfterApply` MUST return `claim+stale` through the default branch, so the Running slot freed by the move lets the dispatcher claim the next ready card. An ignored event, a failed read, and a failed write MUST schedule no pass.

#### Scenario: Auto review frees a slot and wakes claim

- **WHEN** `maxConcurrentRunning` is `1`, a ready card with an assignee waits, and the single `running` card moves to `review` through the session-events route
- **THEN** `wakeModeAfterApply('requestReview', before, after)` returns `claim+stale` and, after `flushDispatcherPasses`, the waiting ready card has been started

#### Scenario: Auto block wakes claim and stale

- **WHEN** a `running` card moves to `blocked` through the session-events route
- **THEN** `wakeModeAfterApply('blockCard', before, after)` returns `claim+stale`

#### Scenario: Ignored event starts nothing

- **WHEN** the same ready card waits with a free slot and the session-events route ignores an event (no card, goal card, subagent, missing content)
- **THEN** after `flushDispatcherPasses` no start was made by that event

### Requirement: Leave-running clears assigneeSessionId for redispatch

Any domain or service path that moves a card out of `running` except `blockAwaitingInput` (and the matching resume that returns to the same session) MUST omit `assigneeSessionId`. Reject review, unblock-after-failure paths that land in `ready`, raw move out of `running`, `requestReview`, typed `blockCard`, and `completeCard` from `running` MUST clear the session id so a later ready card can be claimed. The service SHOULD best-effort `sessions.stop` the prior id when clearing outside awaiting-input (stop failure logged; MUST NOT fail the user command).

#### Scenario: Reject to ready allows redispatch

- **WHEN** a card leaves `running` for `review` then is rejected to `ready`
- **THEN** the ready card omits `assigneeSessionId` and a later claim pass may start a new session

#### Scenario: Awaiting-input keeps session

- **WHEN** `blockAwaitingInput` moves a running card to blocked
- **THEN** `assigneeSessionId` is preserved

### Requirement: Board default project setting

`BoardState` MUST support optional `defaultProjectId` (string). `createEmptyBoard` MUST omit it. `setBoardDispatcherSettings` MUST accept optional `defaultProjectId`: omitted input keeps the current value, `null` omits the key, a string whose trim is empty MUST throw `Default project id is required` and MUST NOT change the board, and any other string MUST be stored verbatim. The service apply wire MUST allow `defaultProjectId` as `null` or a non-blank string on `setBoardDispatcherSettings` and MUST reject a blank string with `400` `Invalid apply wire`. The board-settings dispatcher section MUST show a text field labeled `Default project` with a visible hint `Empty leaves the default project off`. An empty draft MUST send `null` and MUST NOT send a project id. `maxConcurrentRunning` MUST remain unset until a person sets it. This change MUST NOT write a numeric default for that cap.

#### Scenario: Empty default project stays off

- **WHEN** dispatcher settings are saved with an empty Default project draft
- **THEN** the apply input sends `defaultProjectId: null` and the stored board omits `defaultProjectId`

#### Scenario: Saved default project round-trips through settings

- **WHEN** the user enters project id `p1` and saves dispatcher settings
- **THEN** the board stores `defaultProjectId` `p1` and the next open shows `p1`

#### Scenario: Blank default project is rejected

- **WHEN** `setBoardDispatcherSettings` is called with `defaultProjectId` `   `
- **THEN** it throws `Default project id is required` and the previous board is unchanged

### Requirement: Agent ready create resolves the board default project

`resolveAgentAssigneeProject` MUST return a requested non-blank string unchanged. When the request is absent, `null`, or blank after trim, and `columnId` is `ready`, and `defaultProjectId` is a non-blank string, it MUST return that default. Otherwise it MUST return the original request. `createCard` with `agentPlacement: true` MUST apply that result before `assertAgentCreateColumn`. `createCardGraph` MUST assert and store the same resolved id. A ready create that still has no project MUST throw `Project is required to create a ready card`. A non-ready create MUST NOT receive `defaultProjectId`. An explicit non-blank agent project MUST be stored even when a different default is set. Human create (`agentPlacement` not `true`) MUST NOT copy the default onto the new card.

#### Scenario: Agent ready create uses the default

- **WHEN** `createCard` runs with `agentPlacement: true`, column `ready`, no `assigneeProjectId`, and board `defaultProjectId` `p1`
- **THEN** the stored card is `ready` with `assigneeProjectId` `p1`

#### Scenario: Agent ready create without default is rejected

- **WHEN** `createCard` runs with `agentPlacement: true`, column `ready`, no `assigneeProjectId`, and no `defaultProjectId`
- **THEN** it throws `Project is required to create a ready card`

#### Scenario: Agent project wins over the default

- **WHEN** `createCard` runs with `agentPlacement: true`, column `ready`, `assigneeProjectId` `agent-p`, and board `defaultProjectId` `board-p`
- **THEN** the stored card has `assigneeProjectId` `agent-p`

#### Scenario: Graph ready node uses the default

- **WHEN** `createCardGraph` creates a `ready` node that omits `assigneeProjectId` and the board default is `p1`
- **THEN** that card is stored with `assigneeProjectId` `p1`

#### Scenario: Todo create does not take the default

- **WHEN** `createCard` runs with `agentPlacement: true`, column `todo`, no project, and board `defaultProjectId` `p1`
- **THEN** the stored card omits `assigneeProjectId`

### Requirement: Claim applies the default project before preflight

`prepareNextClaim` MUST, for a claim candidate whose `assigneeProjectId` is absent, when `defaultProjectId` is set, assign that project with `setCardAssignee` and append a `card.assigned` event before `validateCardReadyToStart`. The following claim MUST use that project id. When the default is unset, a candidate with no project MUST still fail preflight with `Project is required to start` and MUST follow the living failure-count rules. A future `scheduledAtIso` MUST remain excluded by `listDispatchClaimCandidates` and MUST NOT be assigned on that pass. Unset `maxConcurrentRunning` MUST still prepare no claim.

#### Scenario: Ready card without a project starts when cap and default are set

- **WHEN** `maxConcurrentRunning` is `1`, `defaultProjectId` is `p1`, and a `ready` card has no `assigneeProjectId`
- **THEN** `prepareNextClaim` assigns `p1`, records `card.assigned`, and returns a prepared claim whose `projectId` is `p1`

#### Scenario: No default still fails preflight

- **WHEN** `maxConcurrentRunning` is set, `defaultProjectId` is unset, and a `ready` card has no project
- **THEN** no session is prepared and the failure follows the living `Project is required to start` path

#### Scenario: Unset cap does not claim

- **WHEN** `maxConcurrentRunning` is unset and `defaultProjectId` is `p1`
- **THEN** `prepareNextClaim` returns no prepared claim

### Requirement: Dispatch idle reasons

The domain MUST export `explainDispatchIdle(board, nowIso)`. The result MUST list only these reasons. When `maxConcurrentRunning` is unset, the first reason MUST be `{ code: 'dispatcher_off', message: 'Dispatcher is off: maxConcurrentRunning is unset' }` with no `cardId`, including when there are no `ready` cards. When `dispatchFailureLimit` is unset, the next board-level reason MUST be `{ code: 'failure_limit_unset', message: 'limit unset' }` with no `cardId`. When `dispatchFailureLimit` is set, that reason MUST be absent. Each `ready` card, in `cardsInColumn` order, MUST then contribute, in this order, only the reasons that apply: `missing_project` with message `Project is required to start` when the card has no project and `defaultProjectId` is unset; `future_schedule` with message `Scheduled start is in the future` when `scheduledAtIso > nowIso`. A ready card that the default project would fill MUST NOT receive `missing_project`. After those ready reasons, each card in `cardsInColumn(board, 'blocked')` MUST contribute exactly one reason: `blocked_needs_input` with message `Blocked needs input` when `blockType` is `needs_input` and `awaitingInput` is omitted; `blocked_needs_input` with message `Blocked needs input: <kind>` when `awaitingInput` is set; `blocked_dependency` with message `Blocked on a dependency` when `blockType` is `dependency`; `blocked_capability` with message `Blocked on capability` when `blockType` is `capability`. No reason MAY name a full cap. `failure_limit_unset` MUST NOT by itself stop a claim pass. The board UI MUST render `section.board-dispatch-idle` outside the settings dialog when the list is non-empty, one line per reason, and MUST omit that section when the list is empty. `GET /v1/boards/:slug/dispatch-idle` MUST require bearer auth, MUST use the service clock as `nowIso`, MUST return `200` `{ reasons }` for an active board, and MUST use the same unknown-or-archived slug error as `GET /v1/document`. `kanban_diagnostics` MUST print each reason as `<cardId>: <message>` when `cardId` is set and as `<message>` when it is not.

#### Scenario: Unset cap is the dispatcher-off reason

- **WHEN** `explainDispatchIdle` runs for a board with no `maxConcurrentRunning`
- **THEN** the reasons include `dispatcher_off` and message `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Missing project is reported only without a default

- **WHEN** a `ready` card has no project and `defaultProjectId` is unset
- **THEN** the reasons include that card id with `missing_project` and message `Project is required to start`

#### Scenario: Default project suppresses the missing-project reason

- **WHEN** a `ready` card has no project, `defaultProjectId` is `p1`, and `maxConcurrentRunning` is `1`
- **THEN** the reasons do not include `missing_project` for that card

#### Scenario: Future schedule is reported

- **WHEN** a `ready` card has `scheduledAtIso` after `nowIso`
- **THEN** the reasons include `future_schedule` with message `Scheduled start is in the future` for that card

#### Scenario: Blocked cards are reported after ready reasons

- **WHEN** one blocked card has `blockType` `needs_input` and `awaitingInput` `question`, and another has `blockType` `dependency`
- **THEN** the reasons include `Blocked needs input: question` and `Blocked on a dependency` with those card ids, after any ready reasons

#### Scenario: Board shows the idle section

- **WHEN** the board is painted and `maxConcurrentRunning` is unset
- **THEN** `section.board-dispatch-idle` is in the document outside the settings dialog and its text includes `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Unset failure limit shows the warning

- **WHEN** `dispatchFailureLimit` is omitted
- **THEN** `explainDispatchIdle` includes `failure_limit_unset` with message `limit unset` and no `cardId`, and the painted idle section includes `limit unset`

#### Scenario: A set failure limit omits the warning

- **WHEN** `dispatchFailureLimit` is `2` and `maxConcurrentRunning` is `1` and no ready or blocked card has an idle reason
- **THEN** `explainDispatchIdle` does not include `failure_limit_unset` and the idle section is omitted

### Requirement: Triage cards are claim candidates after ready cards

A claim pass that already selects ready candidates MUST then select triage candidates from unfiltered `board.tasks` where `columnId === 'triage'`, `triageDecomposedChildIds` is omitted, `assigneeSessionId` is omitted, and `triageAgentPending` is omitted. Triage order MUST match `compareCards` / `cardsInColumn(board, 'triage')`. Ready candidates MUST be considered before triage candidates. `autoDecompose` MUST NOT be read. The same `maxConcurrentRunning` rule applies: when it is unset the pass starts zero sessions, including triage. Slot count for both caps MUST be the number of tasks with `columnId === 'running'` plus triage tasks that have `triageAgentPending: true` or an `assigneeSessionId`. The per-project cap MUST use the card project when set, otherwise `defaultProjectId` when that value is non-blank. A triage card with neither MUST fail preflight with `Project is required to start` and MUST NOT be claimed.

#### Scenario: Unset cap does not start a triage card

- **WHEN** a claim pass runs with `maxConcurrentRunning` unset and a triage card has a project and no decompose marker
- **THEN** the pass starts zero sessions

#### Scenario: Triage card is claimed after ready cards

- **WHEN** `maxConcurrentRunning` is 1 and both one eligible ready card and one eligible triage card exist
- **THEN** the ready card is claimed and the triage card is not claimed on that pass

#### Scenario: Triage card starts when capacity remains

- **WHEN** `maxConcurrentRunning` is set, no ready candidate remains, and a triage card has a project, no marker, no session, and no pending flag
- **THEN** the pass prepares that triage card

#### Scenario: Marked or in-flight triage cards are skipped

- **WHEN** a triage card has `triageDecomposedChildIds` or `assigneeSessionId` or `triageAgentPending: true`
- **THEN** it is not selected as a triage candidate

### Requirement: Triage claim keeps the column and uses the triage prompt

Triage phase 1, under the catalog mutex, MUST set `triageAgentPending: true` on the card, MUST omit `triageAgentError`, and MUST leave `columnId` as `triage`. It MUST NOT use `claimCardRunning`. Outside the mutex the service MUST call `sessions.start` with `buildTriageAgentPrompt` for that card and the board slug, and with the project id stamped in the same way as a ready claim (existing project, else `defaultProjectId` via `setCardAssignee` and `card.assigned`). On attach the card MUST be in `triage` with that `assigneeSessionId`, `triageAgentPending` omitted, and `triageAgentError` omitted. On start failure the card MUST stay in `triage`, `triageAgentPending` MUST be omitted, `assigneeSessionId` MUST be omitted, and `triageAgentError` MUST be the error text. Failure counting and `blockCard` parking MUST follow the living ready-claim rules, using the same `dispatchFailureLimit`: unset leaves `dispatchFailureCount` omitted; when set, the count increments and a count at the limit parks with `blockType: 'needs_input'`. The same card MUST NOT be retried again inside the same pass after a failure. The service MUST NOT call a model.

`buildTriageAgentPrompt` MUST include `boardSlug`, the card id, the card title, the card description, and these lines: `This card is in triage`, `kanban_clarify`, `kanban_decompose`, `Do not call kanban_complete`, `Do not implement the task`, `Preserve the deliverable type`, `Build a child hierarchy`, `Do not start child work`, `Do not ask the user any question`, and `Do not investigate`. It MUST forbid implementing the card work in this turn, investigating or reading the codebase in this turn, and asking the user; it MUST require preserving the card’s deliverable type (report/research/text stay that outcome; software children only when the card asks for software) with a weather-report example; it MUST require a child hierarchy where same-parent siblings may run in parallel, nesting is sub-work, and the parent becomes Ready only when those children are Done or Archived, teaching `parentChildIndex` links; when the card is vague it MUST instruct the agent to invent a reasonable specification and child split itself. It MUST NOT instruct the agent to finish with `kanban_request_review` or `kanban_block`, and MUST NOT frame implement/fix/patch/optimize/ship as the default child-card outcomes.

#### Scenario: Successful triage claim stays in triage

- **WHEN** a triage card with project `p1` is claimed and `sessions.start` returns a session id
- **THEN** the card is in `triage` with that `assigneeSessionId`, `triageAgentPending` is omitted, and the prompt passed to `sessions.start` contains `kanban_decompose` and the card id

#### Scenario: Start failure stores triageAgentError

- **WHEN** `sessions.start` fails for a triage claim and `dispatchFailureLimit` is unset
- **THEN** the card stays in `triage` without `assigneeSessionId` and without `triageAgentPending`, and `triageAgentError` equals the error text

#### Scenario: Next pass retries a triage card that has an error

- **WHEN** a later claim pass runs for a triage card that has `triageAgentError` and no session, no pending flag, and no marker, and the cap allows a slot
- **THEN** the card is selected again

### Requirement: Create into triage wakes claim

`wakeModeAfterApply` for `createCard` and `createCardGraph` MUST return `claim` when the apply adds a task whose `columnId` is `triage`, including when it adds no `ready` task. Idempotent create replay MUST still wake nothing. Service start MUST keep enqueueing one claim pass per non-archived board, and that pass MUST include triage candidates so cards created while the UI was closed are claimed without a surface.

#### Scenario: Create into triage wakes claim

- **WHEN** `createCard` adds a card in `triage` and no card in `ready`
- **THEN** `wakeModeAfterApply` returns `claim`

#### Scenario: Service start claims an existing triage card

- **WHEN** the service starts with a non-archived board that already has an eligible triage card and `maxConcurrentRunning` set
- **THEN** a claim pass runs without a guest apply and prepares that card

### Requirement: Joined parent uses the assembler prompt

When `buildSessionStartPrompt` runs for a card whose `triageDecomposedChildIds` is set, the prompt MUST include a section that contains `Assembler`, `kanban_show`, each child id, `workReport`, `completionSummary`, and `kanban_complete`. Cards that omit `triageDecomposedChildIds` MUST NOT include that Assembler section.

#### Scenario: Assembler prompt names each child

- **WHEN** a ready parent with `triageDecomposedChildIds: ['c1','c2','c3']` is claimed
- **THEN** the session prompt contains `Assembler`, `kanban_show`, `c1`, `c2`, `c3`, and `kanban_complete`

#### Scenario: Ordinary ready card has no assembler section

- **WHEN** `buildSessionStartPrompt` runs for a ready card that omits `triageDecomposedChildIds`
- **THEN** the prompt does not contain a line `Assembler:`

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

Start failure, a `running` `turn-failed` after `nudgeMaxAttempts` is exhausted, a `triage` `turn-failed`, and orphan reclaim MUST share `dispatchFailureCount` and `dispatchFailureLimit`. Empty-reply blocks MUST NOT increment the count. Triage `turn-finished` MUST NOT increment the count.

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

### Requirement: Review and judge claims follow triage

A claim pass MUST consider candidates in order: ready, then triage, then review, then goal judge. Review candidates MUST be selected only when resolved `reviewPolicy` is `agent-review`. A review candidate MUST have `columnId === 'review'`, omitted `prCompletionContract`, omitted `prBoundUrl`, omitted `assigneeSessionId`, and omitted `reviewAgentPending`. A goal-judge candidate MUST have `goal === true`, `columnId === 'running'`, `goalAwaitingJudge === true`, `assigneeSessionId` set, `goalJudgeSessionId` omitted, and `goalJudgeStatus` not `match`. `maxConcurrentRunning` unset MUST start zero review sessions and zero judge sessions. Slot count MUST include `running` cards, triage cards with `triageAgentPending` or `assigneeSessionId`, review cards with `reviewAgentPending` or `assigneeSessionId`, and cards with `goalJudgePending` or `goalJudgeSessionId`.

Review phase 1 MUST set `reviewAgentPending: true`, MUST leave `columnId` as `review`, and MUST NOT call `claimCardRunning`. Attach MUST set `assigneeSessionId` and MUST omit `reviewAgentPending`. Start failure MUST omit `reviewAgentPending`, MUST set `reviewAgentError` to the error text, and MUST use `dispatchFailureLimit` the same way triage start failure does. `buildReviewAgentPrompt` MUST be the start prompt.

`requestReview`, `rejectReview` to `ready`, and a goal `turn-finished` that sets `goalAwaitingJudge` MUST wake `claim`. `human` and omitted policy MUST NOT select review candidates.

#### Scenario: Unset cap does not start a review card

- **WHEN** policy is `agent-review`, `maxConcurrentRunning` is unset, and a review card has a project and no PR field
- **THEN** the pass starts zero sessions

#### Scenario: Review card is claimed after ready cards

- **WHEN** policy is `agent-review`, `maxConcurrentRunning` is 1, and both one eligible ready card and one eligible review card exist
- **THEN** the ready card is claimed and the review card is not claimed on that pass

#### Scenario: Agent review starts on the review column

- **WHEN** policy is `agent-review`, the cap allows a slot, and a review card has no PR field and no session
- **THEN** the card stays in `review` with the new `assigneeSessionId` and the start prompt contains `kanban_approve_review` and `kanban_reject_review`

#### Scenario: PR review card is not claimed

- **WHEN** policy is `agent-review` and the only review card has `prCompletionContract`
- **THEN** the pass does not start a session for that card

#### Scenario: Human policy does not claim review

- **WHEN** `reviewPolicy` is omitted and a review card has no session
- **THEN** the pass does not start a session for that card

### Requirement: Review policy setting is a dispatcher setting

`setBoardDispatcherSettings` MUST persist `reviewPolicy` with the other dispatcher settings. The settings dialog MUST include it. Empty input MUST omit the key. The service MUST NOT add a timer or a numeric limit for review or for the judge.

#### Scenario: Settings round-trip agent-review

- **WHEN** the settings command saves `reviewPolicy: 'agent-review'`
- **THEN** the stored board has `reviewPolicy` `agent-review` and a following load returns that value

### Requirement: Autonomy profile control in board settings

The board-settings dispatcher section MUST offer a control labeled `Apply autonomy profile` that applies `applyAutonomyProfile` for the selected board. While that apply is in flight, the control MUST follow the same busy/disable pattern as Save dispatcher settings. On success, dispatcher drafts MUST refresh from the saved board. The control MUST NOT write `defaultProjectId`. Opening Board settings MUST NOT apply the profile by itself.

#### Scenario: Owner applies the profile from settings

- **WHEN** Board settings is open and the owner activates Apply autonomy profile
- **THEN** the surface applies `applyAutonomyProfile` once for the selected board and drafts show the four profile values while the Default project draft stays as it was
