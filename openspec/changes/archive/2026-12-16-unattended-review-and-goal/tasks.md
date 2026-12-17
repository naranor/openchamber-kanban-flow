## 1. Review policy

- [x] 1.1 Add `reviewPolicy` on `BoardState`, settings input, load, and serialize. Omitted means human. Invalid values throw.
- [x] 1.2 Settings dialog control: blank clears, the three names save. Tests for round-trip and reject.

## 2. Auto-approve

- [x] 2.1 After `requestReview` is stored, auto-approve calls `approveReview` with no summary when both PR fields are omitted. Human and agent-review do not. A PR field stays in review and does not call the checks port.
- [x] 2.2 Cover apply, session-event review, and idle review with one helper. Tests for done, PR stay, and human wait.

## 3. Agent review claim

- [x] 3.1 Domain begin, attach, and fail for a review card that stays in `review`. Slot count includes those cards. Candidates follow triage and only when policy is `agent-review` and no PR field.
- [x] 3.2 `buildReviewAgentPrompt`. Start failure uses the shared counter. Tests: cap unset starts nothing; ready wins a single slot; PR card is skipped; attach stays in review.

## 4. Review session verdict

- [x] 4.1 Lookup matches a review card by `assigneeSessionId`. `turn-finished` clears the session and does not increment the failure count. `turn-failed` uses the shared counter.
- [x] 4.2 `kanban_reject_review` to `ready` wakes claim. The next worker prompt contains `reviewSummary`. Approve and reject stop the review session. Tests for reject-then-start and approve-to-done.

## 5. Goal judge session

- [x] 5.1 Goal worker `turn-finished` with a non-blank reply sets `goalAwaitingJudge` and `goalPendingReply` and does not nudge or move. Blank reply, `turn-failed`, and ask events stay ignored.
- [x] 5.2 Claim starts a judge session without replacing `assigneeSessionId`. Prompt is the living judge system and user prompt plus `kanban_goal_verdict`.
- [x] 5.3 Plugin tool `kanban_goal_verdict` calls `applyGoalJudge`. Judged `match` completes under `auto-approve` with no PR field, otherwise requests review. PR field does not complete. Stop judge and worker sessions as specified. Tests with no `generateText`.

## 6. Protocol and check

- [x] 6.1 Append the QA and release sentence to `SESSION_START_PROTOCOL`. Test that the start prompt contains it.
- [x] 6.2 Run `bun test` and `bun run check`. Do not weaken lint config. Do not add a cap, a timer, or a model call in the service.
