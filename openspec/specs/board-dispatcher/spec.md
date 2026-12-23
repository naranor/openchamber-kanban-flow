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

Under the catalog mutex the dispatcher MUST check project assignment, live children, outstanding resource waits, schedule, capacity, runtime pin, required worktree and SDK bounds. It MUST freeze the prompt, model and any confirmed directory and move an eligible worker to Running with an open attempt but no session. Call `sessions.start` outside the mutex. Revalidate the attempt, directory and eligibility before attachment. Attach success MUST retain the failure count. On a pure race, skip attachment without charging a failure and best-effort stop the orphan, logging stop failures.

On start failure the service MUST close an open attempt as abandoned without a summary, clear the claim, and follow the unified counter rules. Host failures including HTTP 429 MUST NOT be silently retried. A failed card MUST NOT be retried within the same pass. Unblocking to Ready clears the counter.

#### Scenario: Successful claim starts session and keeps failure count

- **WHEN** an eligible worker start succeeds
- **THEN** the Running card has an attached session, an open attempt and its existing failure count

#### Scenario: Successful two-phase claim attaches session and keeps failure count

- **WHEN** the prepared unsessioned claim is still current after the host responds
- **THEN** attachment preserves the attempt and count

#### Scenario: Without failure limit count is not written

- **WHEN** an ordinary start fails with no configured failure limit
- **THEN** the service does not manufacture a counter

#### Scenario: Host start failure rolls claim back to ready

- **WHEN** an ordinary host error rolls back an otherwise eligible claim with no limit
- **THEN** it returns to Ready without an assigned session

#### Scenario: Race skip after host start does not increment

- **WHEN** a successful host start no longer matches the claim under the mutex
- **THEN** the stale session is stopped rather than attached and a pure race does not count as a failed attempt

#### Scenario: Race skip stops the orphan session

- **WHEN** another session has attached before the original request returns
- **THEN** the service stops only the orphan, retaining the newer attachment

#### Scenario: Race after start stops orphan session

- **WHEN** the target disappears during launch
- **THEN** the returned session is stopped outside the mutex and stop failures are logged

#### Scenario: Claim forwards card model

- **WHEN** a card pins a provider and model
- **THEN** the host receives the resolved provider/model and pinned prompt

#### Scenario: Frozen pin after prepare

- **WHEN** the configured model changes after preparation
- **THEN** the prepared claim uses its frozen model and prompt and cannot attach to a different worktree

#### Scenario: Host start failure increments and parks at limit

- **WHEN** a start failure reaches the board's configured failure limit
- **THEN** the attempt is closed and the card parks in Blocked with its actual error and no active worker

#### Scenario: Unblock clears dispatch failure count

- **WHEN** unblock returns a card to Ready
- **THEN** the previous dispatch failure count is absent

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

`explainDispatchIdle(board, nowIso)` MUST retain ordered board reasons `dispatcher_off` and `failure_limit_unset` for absent settings, followed by Ready reasons `missing_project` only without an effective project and `future_schedule` for a future start, then Blocked reasons `blocked_needs_input` including any input kind, `blocked_dependency` or `blocked_capability`. Preserve their existing messages. Add outstanding To Do resource waits with card ID, key and owner, and expose machine diagnostics without claiming a human answer is needed. Open parents and full capacity MUST NOT appear as impediments. An unset failure limit alone MUST NOT disable dispatch.

The authenticated `GET /v1/boards/:slug/dispatch-idle` MUST use service time and the active-board lookup, returning `{ reasons }`. `kanban_diagnostics` MUST print one reason per line with a card ID prefix when present. Both surfaces MUST show a nonempty `section.board-dispatch-idle` outside settings only when there are reasons.

#### Scenario: Unset cap is the dispatcher-off reason

- **WHEN** the dispatcher is unconfigured
- **THEN** the first reason is `Dispatcher is off: maxConcurrentRunning is unset`

#### Scenario: Missing project is reported only without a default

- **WHEN** a Ready card has neither an assignment nor a configured project
- **THEN** its reason is `Project is required to start`

#### Scenario: Default project suppresses the missing-project reason

- **WHEN** an unassigned Ready card can use the configured project
- **THEN** no missing-project reason is emitted

#### Scenario: Future schedule is reported

- **WHEN** the scheduled start is later than the service clock
- **THEN** the message is `Scheduled start is in the future`

#### Scenario: Blocked cards are reported after ready reasons

- **WHEN** Ready and Blocked cards both have reasons
- **THEN** Ready diagnostics precede the blocked messages and retain their card IDs

#### Scenario: Board shows the idle section

- **WHEN** the reasons change from non-empty to empty
- **THEN** the visible idle section outside settings disappears

#### Scenario: Unset failure limit shows the warning

- **WHEN** the board has no dispatch failure limit
- **THEN** the board reports `limit unset` without disabling claims on that basis

#### Scenario: A set failure limit omits the warning

- **WHEN** the board has a configured failure limit
- **THEN** no `failure_limit_unset` reason appears

#### Scenario: Mixed causes

- **WHEN** the board contains a pending question, an infrastructure failure and a lock waiter
- **THEN** the UI and diagnostics distinguish the question, machine cause and resource owner without reporting an open parent as a blocker

### Requirement: Triage cards are claim candidates after ready cards

After eligible Ready workers, the dispatcher MUST select Triage cards from unfiltered `board.tasks` in `cardsInColumn` order. It MUST exclude pending, attached or already settled claims and MUST NOT exclude a newly requested pass because of a previous decomposition marker. It MUST NOT consult `autoDecompose`. Existing global and project capacity rules apply, including pending and attached Triage slots. An unset `maxConcurrentRunning` disables starts. Resolve the assigned project, then the explicitly configured board default; if neither exists fail before claim with `Project is required to start`.

#### Scenario: Triage card is claimed after ready cards

- **WHEN** only one configured slot remains and both candidates are eligible
- **THEN** the Ready worker starts first

#### Scenario: Triage card starts when capacity remains

- **WHEN** a marked card explicitly reenters Triage and capacity remains after Ready claims
- **THEN** it is eligible once, and another pass cannot claim it while pending or attached

#### Scenario: Marked or in-flight triage cards are skipped

- **WHEN** a marked card has a settled claim with no fresh request, or a claim is pending or attached
- **THEN** another pass skips it; provenance alone never excludes a fresh request

#### Scenario: Unset cap does not start a triage card

- **WHEN** `maxConcurrentRunning` is unset
- **THEN** neither a fresh nor a returning Triage card starts

### Requirement: Triage claim keeps the column and uses the triage prompt

Phase one MUST set `triageAgentPending`, clear `triageAgentError`, stamp the resolved project with its assignment event if needed, and keep the card in Triage without opening a worker attempt. Start the host session outside the mutex using `buildTriageAgentPrompt`. The service MUST NOT call a model. Successful attachment sets `assigneeSessionId` and clears pending/error. A failed start clears pending/session, records the diagnostic and follows the unified counter rules.

The prompt MUST contain the supplied board slug, card ID, title and description, distinguish instructions from card data, and direct the agent to inspect the current card, history, decisions and existing producers using board reads. It MUST preserve the deliverable type with the weather report example, teach producer-as-child links including `parentChildIndex`, allow clarification without children, and permit `kanban_block` if progress is impossible. It MUST forbid invented requirements, duplicate tasks, implementation, repository investigation, starting children, direct user interrogation and completing or reviewing the work. It MUST NOT require a split.

#### Scenario: Successful triage claim stays in triage

- **WHEN** a Triage session attaches
- **THEN** the card stays in Triage with its session ID and no pending flag

#### Scenario: Unchanged missing inputs

- **WHEN** the prior run and orchestrator comment both identify unavailable inputs
- **THEN** the agent can inspect that evidence, reuse existing producers or return to Blocked, without being instructed to manufacture a split

#### Scenario: Start failure stores triageAgentError

- **WHEN** a Triage start fails before attachment
- **THEN** no session or pending flag survives and the diagnostic is visible without a synthetic worker run

#### Scenario: Next pass retries a triage card that has an error

- **WHEN** an ordinary failed start remains eligible under the existing dispatcher policy
- **THEN** a later pass may claim it without treating a settled obstacle as a failed start

### Requirement: Create into triage wakes claim

`wakeModeAfterApply` for `createCard` and `createCardGraph` MUST return `claim` when the apply adds a task whose `columnId` is `triage`, including when it adds no `ready` task. Idempotent create replay MUST still wake nothing. Service start MUST keep enqueueing one claim pass per non-archived board, and that pass MUST include triage candidates so cards created while the UI was closed are claimed without a surface.

#### Scenario: Create into triage wakes claim

- **WHEN** `createCard` adds a card in `triage` and no card in `ready`
- **THEN** `wakeModeAfterApply` returns `claim`

#### Scenario: Service start claims an existing triage card

- **WHEN** the service starts with a non-archived board that already has an eligible triage card and `maxConcurrentRunning` set
- **THEN** a claim pass runs without a guest apply and prepares that card

### Requirement: Joined parent uses the assembler prompt

Worker instructions MUST obtain direct children from current `parentIds`, not a historical list. For a marked parent with live children include `Assembler`, `kanban_show`, each current child ID, `workReport`, `completionSummary` and `kanban_complete`. Unmarked consumers MUST receive the current child-result instructions without acquiring an Assembler role solely from their title. A former parent without current children MUST NOT receive stale assembly instructions.

#### Scenario: Assembler prompt names each child

- **WHEN** a former child was unlinked and a different producer is now attached
- **THEN** the prompt requests the current producer's results, not those of the unlinked card

#### Scenario: Ordinary ready card has no assembler section

- **WHEN** the dispatcher starts an unmarked card
- **THEN** its prompt omits the Assembler section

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

Start failures, orphan reclamation, Triage turn failures and Running turn failures after applicable recovery nudges MUST share the configured `dispatchFailureLimit` and `dispatchFailureCount`. Unset limits leave the counter omitted. A configured counter increments once per actual failure, not on replay, empty replies, Triage `turn-finished`, or lock waits. Successful attachment preserves it and an unblock to Ready clears it.

At the configured threshold park via `blockCard`. Before that threshold ordinary failed claims return to Ready or Triage without a session. With the limit unset, ordinary start failure and orphan reclaim return to Ready, ordinary Triage failure stays in Triage and an unhandled Running turn failure blocks. Confirmed quota or infrastructure unavailability MUST instead suspend affected work in Blocked pending new evidence, independently of counter configuration. Machine parks use `capability` with the actual diagnostic. The orphan reasons remain `Running card has no session` and `Host session is gone`.

#### Scenario: Quota response

- **WHEN** a host start or turn explicitly reports quota exhaustion
- **THEN** the worker slot is released and subsequent claim passes do not keep sending prompts or ask for human input

#### Scenario: Turn failures share the limit and end blocked

- **WHEN** ordinary failed turns reach the configured threshold across attempts
- **THEN** the card parks with the latest failure diagnostic and no new session

#### Scenario: Under the limit a turn failure returns to ready

- **WHEN** an ordinary failed turn counts below the configured threshold and no other gate applies
- **THEN** the worker returns to Ready with the incremented count

#### Scenario: Reclaim at the limit blocks instead of starting

- **WHEN** a missing worker session reaches the configured failure threshold
- **THEN** the card parks with `Running card has no session` instead of dispatching again

#### Scenario: Unset limit does not write a count on reclaim

- **WHEN** the host confirms a Running session is gone and no failure limit is configured
- **THEN** ordinary reclaim restores Ready without manufacturing a count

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

### Requirement: Manual triage run is not gated by dispatcher cap

Automatic triage claim MUST keep the living rule that unset `maxConcurrentRunning` starts nothing. `POST /v1/triage/run` MUST start the named triage card even when `maxConcurrentRunning` is unset. The manual route MUST still refuse a card that is already pending or attached. The manual route MUST count toward the living in-flight triage slot rules when a cap is set, and MUST NOT invent a new numeric limit. Dispatcher candidate order and create-into-triage wake MUST stay unchanged.

#### Scenario: Automatic claim stays off when cap is unset

- **WHEN** `maxConcurrentRunning` is unset and a triage card is eligible
- **THEN** a claim pass starts no triage session

#### Scenario: Manual run starts while cap is unset

- **WHEN** `maxConcurrentRunning` is unset and `POST /v1/triage/run` names an eligible triage card with a project
- **THEN** that one card starts and no other triage card is claimed by that request
