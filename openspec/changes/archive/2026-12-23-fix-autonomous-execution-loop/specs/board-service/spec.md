## ADDED Requirements

### Requirement: Atomic and replayable Triage repair

The service MUST validate board, caller, active claim, observed card and affected graph under the catalog queue. Compare the expected state of each affected card and incident link set, not unrelated board activity. Stage edits and placements in memory and publish a single validated catalog update with contiguous events. Only after commit may the service emit and wake dispatch. Stale or unauthorized edits MUST fail without partial writes. Host calls MUST remain outside the mutex.

#### Scenario: Concurrent worker changes the graph

- **WHEN** a producer or one of its observed links changes between inspection and apply
- **THEN** the stale repair is refused, the concurrent change survives, and the agent must reread before editing

### Requirement: Stable repair identity

Scope a repair identity to the board, card, claim and operation. An authorized identical replay MUST return the original result including any created IDs without extra writes, emits, stops or wakes. Reuse with different inputs MUST fail. A journal position alone MUST NOT identify a recovery.

#### Scenario: Lost acknowledgement

- **WHEN** the client repeats an already committed repair after restart
- **THEN** the original receipt is returned without recreating work, even though the claim has ended

### Requirement: Resource acquisition is a serialized worker operation

Authenticated `POST /v1/locks/acquire` MUST accept the board slug, caller session, resource and parent ID. Derive the worker from its live claim. Under the catalog queue, check ownership and persist grant or contention with the affected attempt. A contending worker MUST receive a wait result rather than apparent permission. The endpoint MUST NOT expose the full board or require a model call.

#### Scenario: Conflicting acquisition

- **WHEN** concurrent requests target a free key in the same resource namespace
- **THEN** one owner is committed and the competing worker is parked without a window for a second grant

## MODIFIED Requirements

### Requirement: Triage column session events retry instead of review

Terminal session events MUST match only the still-attached Triage claim. They MUST NOT request review. Clear the active session and pending flag. An ordinary `turn-failed` MUST retain its failure reason and follow the unified dispatcher policy. A `turn-finished` without a committed decision MUST report `Triage agent ended without a decision` without incrementing the failure counter or automatically replaying the unchanged claim. It MUST NOT be mistaken for a successful split. Only fresh eligible work may start on a later wake. Question and permission events on Triage remain outside the Running awaiting-input flow.

#### Scenario: Late host event

- **WHEN** the old Triage session reports termination after a successful repair or another attachment
- **THEN** the committed outcome and any newer claim remain unchanged

#### Scenario: Turn finished on a triage card stores the error

- **WHEN** a Triage session ends without a terminal decision
- **THEN** the error is visible, no worker or review is started and another tick does not launch the same claim again

#### Scenario: Turn finished does not request review

- **WHEN** a Triage session finishes unexpectedly
- **THEN** the service emits no `requestReview` command

#### Scenario: Triage turn-failed at the limit blocks

- **WHEN** an ordinary failed Triage turn exhausts the configured failure limit
- **THEN** the card parks in Blocked with no attached Triage session

### Requirement: Successful triage composite clears the agent session

Mutating `kind: 'decompose'`, terminal `kind: 'repair'` and a terminal Triage block MUST clear the pending flag, error and assignment, commit before best-effort stop, and preserve the result if stop fails. Only stop the previous attached session. Preliminary `specifyTriageCard` and `kind: 'specify'` MUST keep the session and Triage placement. A replay or `triage_children_already_created` notice MUST NOT write or stop any session.

#### Scenario: Decompose clears the triage session

- **WHEN** an attached Triage agent commits a fresh graph
- **THEN** the attachment clears and the service stops that session after commit

#### Scenario: Specify does not stop the triage session

- **WHEN** the agent corrects a brief provisionally and then finalizes the existing links
- **THEN** the preliminary write retains the session and the committed terminal write clears it without requiring a child

#### Scenario: Replay does not create children or stop a session

- **WHEN** a delivered command is replayed while a later session is attached
- **THEN** neither the graph nor the new session is affected

### Requirement: Origin turns are sent once per event

Scan after catalog changes and on load. For a subscribed root, `card.completed` and its corresponding move to Done MUST produce one send; a direct move to Done without completion also produces one. Child completion MUST NOT send. A new `card.blocked` or `card.awaiting_input` on the root or a transitive descendant MUST produce one send to its origin. A Triage restatement of the same unresolved occurrence MUST be recorded without starting another origin turn. A fresh occurrence MUST remain deliverable even with identical wording. A dispatcher park MUST NOT generate an extra turn.

Preserve `Kanban root <cardId> is done.` with optional completion summary and attachment paths, and `Kanban card <cardId> is blocked.` with `Reason: <reason>` or `Reason: awaiting input (<kind>)`. Prompts beyond the SDK's `GUEST_ATTACH_TEXT_MAX` MUST NOT be sent or claimed. Persist `originDeliveredSeqs` before sending, including paired move events, and retain claims after send errors. Recovery occurrence identity MUST remain stable across restarts and event renumbering.

#### Scenario: Blocked sends one turn with the reason

- **WHEN** a new unresolved cause first blocks an origin-linked card
- **THEN** the origin receives a single turn with that cause

#### Scenario: Exhausted park is one blocked turn

- **WHEN** an exhausted park produces both block and exhaustion events
- **THEN** only one Blocked turn is sent for the obstacle

#### Scenario: Restart does not repeat a claimed seq

- **WHEN** Triage confirms the same unresolved occurrence and the service reloads the catalog
- **THEN** the original block and its explanation remain visible with no further `sessions.send` for the occurrence

#### Scenario: A different attempt hits the same problem

- **WHEN** a new worker attempt reports the same text as a previously delivered block
- **THEN** that new occurrence is notified once rather than suppressed by text matching

#### Scenario: Root done sends one turn

- **WHEN** the root has a completion, a corresponding move and attachments
- **THEN** one prompt includes the summary and paths and reloading does not repeat it
