# autonomy-chain Specification

## Purpose

Acceptance of the closed-UI path from an origin task through decompose, start, join, assembler review, and one origin turn. It also holds the failure cases and the owner-set board fields. Empty settings stay empty.

## Requirements

### Requirement: Closed-UI autonomous chain

With the panel and page unmounted, and with the five owner settings present (`maxConcurrentRunning`, `defaultProjectId`, `reviewPolicy` `auto-approve`, `waitingInputPollSeconds`, `dispatchFailureLimit`), the service MUST finish the chain in the scenarios below. Child completion joins the parent. The assembler review is the review step. The product MUST NOT fill a setting the owner left unset.

#### Scenario: Task reaches the origin session with the UI closed

- **WHEN** an origin session creates a triage card graph, the dispatcher starts that triage session, decompose links new child cards only to that root, those children are started and `completeCard` closes them, the parent joins to `ready`, and the assembler session then `requestReview`s under `auto-approve`
- **THEN** the root and each child are in `done`, no panel or page module is loaded, and the origin session has one turn whose text says that root is done

#### Scenario: Restart does not repeat delivery or decompose

- **WHEN** a new service process opens that same document and decompose is applied again for that root
- **THEN** the origin session has no second done turn and the card count is unchanged

#### Scenario: Unset cap starts nothing

- **WHEN** `maxConcurrentRunning` is unset and a triage card exists
- **THEN** the dispatcher starts no session

### Requirement: Autonomous chain failure handling

With the UI closed and `dispatchFailureLimit` set by the owner, a `turn-failed` delivery and a thrown session start MUST park the card in `blocked` with `needs_input` once the count reaches that limit. A session that is the card assignee MUST NOT unblock a card. An orchestrator session MUST resolve that `needs_input` block with a decision, after which the dispatcher MUST start the card again when `maxConcurrentRunning` is set.

#### Scenario: Turn failure parks the card

- **WHEN** a started card receives `turn-failed` and the failure count reaches `dispatchFailureLimit`
- **THEN** the card is in `blocked` with `blockType` `needs_input` and a reason, and no person moved it

#### Scenario: Thrown start parks the card

- **WHEN** `startServiceSession` throws and the failure count reaches `dispatchFailureLimit`
- **THEN** the card is in `blocked` with `needs_input` and the start error is in the reason

#### Scenario: Orchestrator resolves the block and the card starts

- **WHEN** the assignee session calls `unblockCard` and a different session calls `resolveBlockedCard` with a decision
- **THEN** the unblock is refused with `Worker cannot unblock a card`, the card leaves `blocked`, and the dispatcher attaches a new session

### Requirement: Owner-set autonomous settings

`README.md` MUST document the five owner-set autonomous fields and MUST NOT put a digit in that section. The same section MUST name the `Apply autonomy profile` action, state that it sets the four non-project autonomous fields from the owner-approved profile, and state that it leaves `defaultProjectId` for the owner so model-backed steps that need a project stay owner-driven until that field is set.

#### Scenario: README lists the five settings and no number

- **WHEN** a reader opens the autonomous-mode section of `README.md`
- **THEN** the section names `maxConcurrentRunning`, `defaultProjectId`, `reviewPolicy`, `waitingInputPollSeconds`, and `dispatchFailureLimit`, states that unset means no starts, no default project, `human` review, no tick, and no park-by-count, and contains no digit

#### Scenario: README names the autonomy profile action

- **WHEN** a reader opens the autonomous-mode section of `README.md`
- **THEN** the section names `Apply autonomy profile`, states that the action does not set `defaultProjectId`, and still contains no digit
