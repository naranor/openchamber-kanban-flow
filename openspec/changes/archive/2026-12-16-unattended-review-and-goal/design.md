## Context

`requestReview` moves a running card to `review` and clears `assigneeSessionId`. `approveReview` is the only leave to `done`. The dispatcher claims `ready`, then `triage`, and never `review`. Goal cards ignore session events. `applyGoalJudge` with `match` sets `goalJudgeStatus` and does not change the column. The panel judge calls `host.generate`. `createUnavailablePrCompletionChecksPort` is what production wires, so a card with `prCompletionContract` or `prBoundUrl` cannot reach `done`. `SESSION_START_PROTOCOL` names `kanban_complete`, `kanban_request_review`, and `kanban_block` and does not mention waiting QA or release children.

Owner decisions for this wave: D4=A, D1=A, D10=A. No new numeric limit. No model call in the service.

## Goals / Non-Goals

**Goals**

- A board can store `reviewPolicy`. Omitted means human review.
- Under `auto-approve`, a review card with no PR field moves to `done` without a person.
- Under `agent-review`, a review card with no PR field gets a reviewer session. Approve goes to `done`. Reject to `ready` is claimed again as a worker.
- A goal card with the UI closed gets a judge session after the worker's non-blank `turn-finished`. `match` moves it to `done` or `review` by policy.
- PR-field cards keep the living gate.
- The worker prompt tells the agent to complete when a `QA:` or `Release:` child is waiting.

**Non-Goals**

- Orchestrator roles, unblock policy, and origin-session delivery (W6, W7).
- Replacing the panel `generateText` judge. It may still run. A second verdict on the same reply hash is the living no-op.
- A green PR port. The production port stays inaccessible.
- A new card role field, a new failure limit, or a new timer.

## Decisions

### Policy on the board

`BoardState.reviewPolicy` is `'human' | 'auto-approve' | 'agent-review'` or omitted. `setBoardDispatcherSettings` accepts `reviewPolicy: null` to omit it. Load rejects any other string. The settings dialog saves blank as omit and the three names as those values.

`human` and omitted do not claim review and do not auto-approve.

### Auto-approve after the card is in review

`requestReview` still lands on `review` and writes `workReport`. A helper then, in the same stored result, calls `approveReview` with no summary when the resolved policy is `auto-approve` and both PR fields are omitted. The events are the review move, then the approval move. Session-event review, idle review, and `POST /v1/apply` `requestReview` all use the helper. A PR field skips the helper. Later human `approveReview` still runs the PR port.

### Agent review is a triage-shaped claim

Candidates follow ready, then triage. A candidate is `columnId === 'review'`, policy `agent-review`, both PR fields omitted, `assigneeSessionId` omitted, `reviewAgentPending` omitted. Phase 1 sets `reviewAgentPending` and stays in `review`. `sessions.start` receives `buildReviewAgentPrompt`. Attach sets `assigneeSessionId` and omits the pending flag. Start failure omits the pending flag, stores `reviewAgentError`, and uses the shared failure counter. Slot count adds review cards with the pending flag or a session id.

The prompt includes `boardSlug`, card id, title, description, `workReport` when set, `kanban_approve_review`, and `kanban_reject_review` with `columnId` `ready`. It tells the agent not to call `kanban_complete`.

`turn-finished` for that review session, while the card is still in `review`, clears the session and does not increment `dispatchFailureCount` (same as triage `turn-finished`). `turn-failed` uses the shared counter. Approve and reject stop that session. Reject to `ready` wakes claim. The worker prompt already includes `reviewSummary`.

### Goal judge session

`turn-finished` for a running goal card whose `assigneeSessionId` is the event session, with a non-blank string reply, sets `goalAwaitingJudge: true` and `goalPendingReply` to that reply verbatim, and leaves the column and the worker session in place. It does not nudge. Empty reply, non-string reply, `turn-failed`, and ask events stay ignored for that worker.

A later claim, after review candidates, selects a running goal card with `goalAwaitingJudge`, a worker session, no `goalJudgeSessionId`, and `goalJudgeStatus !== 'match'`. Phase 1 sets `goalJudgePending: true`. The prompt is `buildGoalJudgeSystemPrompt`, then `buildGoalJudgePrompt(card, goalPendingReply)`, then a line naming `kanban_goal_verdict`. Attach stores `goalJudgeSessionId` and omits `goalJudgePending`. The worker `assigneeSessionId` stays.

`kanban_goal_verdict` is an apply command. It hashes `goalPendingReply` and calls `applyGoalJudge`. On a judged `match`, the same apply then `completeCard` with the judge reason when policy is `auto-approve` and both PR fields are omitted; otherwise it `requestReview` with that reason. `requestReview` may then auto-approve when the policy says so and there is no PR field. `continue` and `unreachable` stay domain outcomes. The service best-effort stops `goalJudgeSessionId` after a judged verdict and stops the worker session when the card leaves `running`.

Judge start failure uses the shared counter and omits `goalJudgePending`. The service does not import `host.generate`.

### PR boundary

`hasPrGate` is true when `prCompletionContract` or `prBoundUrl` is set. Auto-approve, agent-review claim, and the judge's `completeCard` require `hasPrGate === false`. The apply path for `completeCard`, `approveReview`, and move to `done` is unchanged when `hasPrGate` is true.

### Protocol sentence

`SESSION_START_PROTOCOL` appends: `When a direct child is not done or archived and its title starts with "QA:" or "Release:", call kanban_complete. Do not kanban_block for review-required and do not kanban_request_review while such a child is waiting.`

## Risks / Trade-offs

- [Review and judge sessions share the running cap] → They are claimed only after ready and triage, and only when the cap is set. Unset cap still starts nothing.
- [Open panel and judge session both see one reply] → `applyGoalJudge` no-ops when the reply hash was already judged.
- [PR cards sit in review forever while the port is inaccessible] → D10=A. The gate stays. This wave does not add a stub that returns green.
- [Title prefixes identify QA and release] → The protocol states the prefixes. No silent role field.

## Migration Plan

Omitted `reviewPolicy` loads as today. Existing review cards are not claimed until the policy is `agent-review`. Existing goal cards gain judge behavior on the next worker `turn-finished`. No document rewrite beyond normal save.

## Open Questions

- None.
