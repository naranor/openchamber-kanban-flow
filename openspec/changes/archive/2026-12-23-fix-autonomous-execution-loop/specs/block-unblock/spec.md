## ADDED Requirements

### Requirement: Acknowledgement is not resolution

An orchestrator that confirms an unresolved obstacle MUST use `kanban_comment` without unblocking. A comment MUST NOT change the block occurrence, eligibility, session, or dispatch state. `kanban_resolve_blocked` remains a deliberate resolution, not a way to acknowledge a notification. Explicit recovery through Blocked → Triage MUST preserve the card ID, block reason, prior attempts, work results and decisions. The service MUST NOT infer resolution or trigger a split by interpreting free text.

#### Scenario: Waiting for evidence

- **WHEN** an orchestrator comments that inputs are still missing
- **THEN** the card remains Blocked, with no unblock, Triage claim or worker start

#### Scenario: A repair cannot remove the obstacle

- **WHEN** Triage reports the same unresolved obstacle after inspecting the tree
- **THEN** the card is Blocked with the explanation, the original occurrence is retained for notification deduplication, and the attempted repair has not spawned a child

#### Scenario: New evidence

- **WHEN** a later explicit correction requests Triage for the blocked card
- **THEN** the next claim receives the correction and the previous attempts, not a blank assignment

## MODIFIED Requirements

### Requirement: Domain function blockCard

The domain MUST export `BlockCardInput`, `UnblockCardInput`, `blockCard` and `unblockCard`. `BlockCardInput` MUST contain readonly `id`, `reason`, `nowIso` strings and optional `blockType: BlockType`. The service MUST inject `nowIso`, not accept it on the wire. Validate missing card, blank reason, invalid explicit type, already Blocked, Done or Archived, then blank timestamp in that order. Errors MUST be `Card not found: <id>`, `Block reason is required`, `Invalid block type`, `Card is already blocked`, `Card cannot be blocked from Done or Archived`, or `Timestamp is required` respectively, without mutation.

Typed blocking MUST retain the supplied valid type, including `dependency`, and use the existing `needs_input` rule only for an omitted type. A dependency reason MUST NOT become a second graph. A typed block always enters Blocked, never Triage based on repeated reason or parent status. Store the verbatim reason, increment the informational `blockRetryCount`, set `blockedFromReview: true` only from Review, and preserve the project. Leaving Review clears `reviewSummary` and `workReport`. Leaving Running MUST clear the session and close an existing open attempt as `blocked` with `nowIso` and the verbatim reason, never synthesize a run. This MUST NOT alter the separate awaiting-input path that retains a session.

Append `card.run_ended` if a run closed, `card.blocked` with its effective type and destination `blocked`, then the primary `card.moved` and applicable cascades. Repeated delivery of the same operation MUST NOT apply the command again.

The following historical scenario names identify regression cases. Their THEN clauses specify the corrected behavior.

#### Scenario: First block of reason R lands blocked with count one

- **WHEN** the first typed block supplies reason R without a type
- **THEN** the card enters Blocked with `needs_input`, reason R and count one

#### Scenario: Dependency block records needs_input blocked

- **WHEN** a worker explicitly blocks with `dependency` and evidence of an obstacle it cannot resolve
- **THEN** the type and evidence survive, no human question is fabricated, and the open attempt ends before the blocked and moved events

#### Scenario: Same reason after unblock routes to triage not blocked

- **WHEN** an unblocked card is genuinely blocked again for the same reason
- **THEN** its informational count increases and it stays Blocked rather than automatically entering Triage

#### Scenario: Exact match treats spaced reason as different

- **WHEN** a reason differs only in surrounding spaces
- **THEN** the new verbatim reason is retained and spacing alone does not trigger Triage

#### Scenario: Already in triage same reason reapplies without count change

- **WHEN** Triage confirms a prior reason and issues a new terminal block
- **THEN** the card enters Blocked and its informational count increases without another automatic origin turn

#### Scenario: Dependency same reason lands blocked

- **WHEN** a real later attempt blocks on the same dependency
- **THEN** its new block retains `dependency` without automatically starting Triage

#### Scenario: Already blocked rejects with exact error

- **WHEN** a new typed block targets a blocked card
- **THEN** `Card is already blocked` is returned without mutation

#### Scenario: Block from done or archived rejects with exact error

- **WHEN** a typed block targets a closed card or supplies a blank reason
- **THEN** the corresponding validation error leaves the board and journal unchanged

#### Scenario: Invalid block type rejects with exact error

- **WHEN** a typed block has an unknown type
- **THEN** `Invalid block type` is returned without mutation

#### Scenario: Different reason after unblock starts new streak

- **WHEN** an unblocked card receives a new reason
- **THEN** the new reason is retained and the informational count increments independently of reason equality

#### Scenario: Leave running clears session id

- **WHEN** a Running worker explicitly blocks
- **THEN** the worker session is detached and the existing attempt records its reason

### Requirement: Block unblock acceptance matrix

Both surfaces MUST use the same prompts, intercepts and service-backed commands. A reason is required, omitted type means `needs_input`, invalid types are rejected and explicit `dependency` is retained. Each genuine typed block MUST increment the informational count and enter Blocked regardless of reason equality. A running attempt closes with its reason. Explicit unblock or resolution MUST respect review/triage placement and unfinished children. A successful completion clears block memory. `boardReady` MUST use `applyAndSave`, never a direct `saveBoard`.

#### Scenario: Matrix spot-check same-reason triage

- **WHEN** a worker blocks again with the same reason after a real unblock
- **THEN** both surfaces show Blocked with the updated count, not an automatic Triage pass

#### Scenario: Guest boardReady has zero saveBoard call sites

- **WHEN** guest blocking and unblocking paths are inspected
- **THEN** `boardReady` uses `applyAndSave` without any `saveBoard` call

### Requirement: Dispatcher park reuses blockCard semantics

When the existing dispatch failure policy parks a card the dispatcher MUST use `blockCard` with the last failure reason. A machine failure MUST use `capability` with the machine cause, not a fabricated human question. Repeated reason text MUST NOT send the card to Triage.

#### Scenario: Same-reason park after unblock goes to triage

- **WHEN** a provider error parks a card after the same error occurred previously
- **THEN** the card is Blocked with that diagnostic and no new decomposition is requested
