## ADDED Requirements

### Requirement: Board review policy

`BoardState` MAY carry `reviewPolicy?: 'human' | 'auto-approve' | 'agent-review'`. Omitted means `human`. Load MUST reject any other value with the living malformed-board error. `setBoardDispatcherSettings` MUST accept `reviewPolicy?: 'human' | 'auto-approve' | 'agent-review' | null`. Null MUST omit the key. A present value other than those three MUST throw `Invalid review policy` and MUST NOT mutate the board. Serialize MUST omit the key when unset and MUST round-trip the three values. The board settings dialog MUST offer a review-policy control whose blank value saves null and whose other values are those three names. `GET` board document MUST include `reviewPolicy` only when set.

#### Scenario: Omitted policy is human

- **WHEN** a board document has no `reviewPolicy` and is loaded
- **THEN** the board omits `reviewPolicy` and resolved policy is `human`

#### Scenario: Invalid policy is rejected

- **WHEN** stored JSON has `reviewPolicy: 'skip'` or settings are saved with `reviewPolicy: 'skip'`
- **THEN** load fails with the malformed-board error and the settings command throws `Invalid review policy` with no mutation

#### Scenario: Null clears the policy

- **WHEN** settings are saved with `reviewPolicy: null` on a board that had `auto-approve`
- **THEN** the saved board omits `reviewPolicy`

### Requirement: Auto-approve leaves review when no PR field is set

When a card enters `review` and the resolved policy is `auto-approve` and `prCompletionContract` and `prBoundUrl` are both omitted, the service MUST apply `approveReview` with `summary` omitted in the same stored result. Events MUST include the move into `review` and then `card.review_approved` and the move into `done`. When either PR field is set, the service MUST leave the card in `review` and MUST NOT call the PR checks port from this shortcut. Resolved policy `human` or omitted MUST NOT auto-approve. `agent-review` MUST NOT auto-approve.

#### Scenario: Auto-approve reaches done

- **WHEN** policy is `auto-approve` and `requestReview` succeeds for a running card with no PR field
- **THEN** the stored card is in `done`, `workReport` is the review summary, and `reviewSummary` is omitted

#### Scenario: PR field stays in review

- **WHEN** policy is `auto-approve` and the card has `prCompletionContract` and `requestReview` succeeds
- **THEN** the card stays in `review` and the PR checks port is not called

#### Scenario: Human policy waits

- **WHEN** policy is omitted and `requestReview` succeeds
- **THEN** the card stays in `review`

### Requirement: Agent review verdict returns ready work to the worker

`buildReviewAgentPrompt` MUST include `boardSlug`, the card id, the title, the description, `workReport` when set, the tool name `kanban_approve_review`, and the tool name `kanban_reject_review` together with column id `ready`. It MUST tell the agent not to call `kanban_complete`. `kanban_approve_review` on that card MUST `approveReview`. `kanban_reject_review` with `columnId: 'ready'` MUST `rejectReview` to `ready` and MUST wake a claim pass. The next claim MUST be allowed to start that ready card, and `buildSessionStartPrompt` MUST include the reject `reviewSummary`. The service MUST best-effort stop the review card's `assigneeSessionId` after a successful approve or reject. Human `rejectReview` to `triage` or `todo` MUST stay allowed.

#### Scenario: Reject to ready is claimed again

- **WHEN** policy is `agent-review`, a review card's session calls `kanban_reject_review` with `columnId` `ready` and reason `fix tests`, and `maxConcurrentRunning` is set
- **THEN** the card is in `ready` with `reviewSummary` `fix tests` and a later claim pass starts a worker session whose prompt contains `fix tests`

#### Scenario: Approve from the review session reaches done

- **WHEN** the review session calls `kanban_approve_review` and the card has no PR field
- **THEN** the card is in `done` and that review session is stopped
