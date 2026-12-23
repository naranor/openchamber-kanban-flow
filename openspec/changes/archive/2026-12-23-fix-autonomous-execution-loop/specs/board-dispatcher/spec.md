## MODIFIED Requirements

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

### Requirement: Joined parent uses the assembler prompt

Worker instructions MUST obtain direct children from current `parentIds`, not a historical list. For a marked parent with live children include `Assembler`, `kanban_show`, each current child ID, `workReport`, `completionSummary` and `kanban_complete`. Unmarked consumers MUST receive the current child-result instructions without acquiring an Assembler role solely from their title. A former parent without current children MUST NOT receive stale assembly instructions.

#### Scenario: Assembler prompt names each child

- **WHEN** a former child was unlinked and a different producer is now attached
- **THEN** the prompt requests the current producer's results, not those of the unlinked card

#### Scenario: Ordinary ready card has no assembler section

- **WHEN** the dispatcher starts an unmarked card
- **THEN** its prompt omits the Assembler section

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
