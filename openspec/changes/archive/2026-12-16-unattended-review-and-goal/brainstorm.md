## Design Summary

Review waits for a person, and the goal judge runs only while a panel is open, so a card never reaches `done` with the UI closed. This change adds a board `reviewPolicy` (`human`, `auto-approve`, `agent-review`; omitted means `human`). `auto-approve` approves a review card that has no PR contract. `agent-review` starts a reviewer session on the review column; `kanban_approve_review` closes it and `kanban_reject_review` to `ready` starts the worker again. A goal card's worker turn starts a judge session. `match` moves the card to `done` or `review` by that policy. Cards with a PR contract stay on the existing gate. The session-start protocol tells the worker to `kanban_complete` when a QA or release child is waiting.

## Alternatives Considered

### Alternative A: Service calls a model

- **Approach**: The service calls `host.generate` for review and for the goal judge, the way the open panel does today.
- **Pros**: One process. No extra session. The judge JSON parser already exists in the panel.
- **Cons**: D1=A forbids a model and keys in the service. `board-service` keeps that ban. A closed UI would still depend on a generate client inside the host service.
- **Why not chosen**: D1=A. The dispatcher already starts agent sessions for triage. Review and the judge use that same start.

### Alternative B: Skip the review column

- **Approach**: `auto-approve` and `agent-review` move `running` straight to `done`. The review column is only for `human`.
- **Pros**: Fewer states. No reviewer session to reclaim.
- **Cons**: Acceptance is `running → review → done`. A reviewer must see `workReport` on a review card. Reject-to-ready needs the card to have entered review. A PR-contract card must remain in review for a person.
- **Why not chosen**: The column stay is the handoff. Policy decides who leaves it.

### Alternative C: Board policy, reviewer session, judge session

- **Approach**: `reviewPolicy` on the board. Omitted means `human` and today's wait. `auto-approve` applies `approveReview` after the card is in `review` when `prCompletionContract` and `prBoundUrl` are both omitted. `agent-review` claims that review card, keeps the column, and starts a session whose prompt names `kanban_approve_review` and `kanban_reject_review` with target `ready`. A goal worker `turn-finished` with a non-blank reply sets `goalAwaitingJudge` and stays `running`. The dispatcher starts a judge session. The judge calls `kanban_goal_verdict`. `match` then `completeCard` when the policy is `auto-approve` and there is no PR contract; otherwise `requestReview`. The service does not call a model. `SESSION_START_PROTOCOL` names waiting `QA:` and `Release:` children.
- **Pros**: Matches D4=A, D1=A, and D10=A. Closed UI can finish a goal card. PR cards do not skip the gate.
- **Cons**: A review session and a judge session occupy `maxConcurrentRunning`. A judge and an open panel can both see the same reply; the second verdict is the existing hash no-op.
- **Why not chosen**: This is the chosen approach.

## Agreed Approach

Alternative C.

D4=A. `reviewPolicy` is optional. Omitted and the explicit value `human` behave as today: the dispatcher does not claim `review`, and only `approveReview` reaches `done`. `auto-approve` approves in the service after the card is in `review`, with no reviewer session, and only when both PR fields are omitted. `agent-review` claims review cards that have no PR field, no `assigneeSessionId`, and no `reviewAgentPending`. Reject from that session uses column `ready`, which the existing claim pass starts again. The prompt includes `reviewSummary` through the living prior-run section.

D1=A. The judge is an agent session. `buildGoalJudgePrompt` and `buildGoalJudgeSystemPrompt` stay the instruction text. The service parses nothing from a model client. `kanban_goal_verdict` calls the living `applyGoalJudge`. `match` then follows the policy: `auto-approve` without a PR field completes; every other case requests review. `continue` and `unreachable` stay on the living judge outcomes. `question-asked`, `permission-asked`, and `turn-failed` on a goal worker stay ignored.

D10=A. `completeCard`, `approveReview`, and a move to `done` keep the living PR check when `prCompletionContract` or `prBoundUrl` is set. Auto-approve and the judge's complete path do not call that move when either field is set. Agent-review does not claim those cards. A person approves them, and the inaccessible port still refuses `done`.

G24. The static protocol block gains one sentence: a direct child that is not `done` or `archived` and whose title starts with `QA:` or `Release:` is finished by `kanban_complete`, not by `kanban_block` for review-required and not by `kanban_request_review`.

## Key Decisions

- Policy values are exactly `human`, `auto-approve`, and `agent-review`. Any other stored or saved value is rejected. Null on the settings command omits the key.
- Review and judge claims run after ready and triage candidates and share `maxConcurrentRunning` and `dispatchFailureLimit`. Unset cap starts nothing, including review and judge.
- Review phase 1 sets `reviewAgentPending` and leaves `columnId` as `review`. It does not use `claimCardRunning`.
- Judge phase 1 sets `goalJudgePending` and does not replace `assigneeSessionId`. Attach writes `goalJudgeSessionId`.
- Worker `turn-finished` on a goal card stores the reply on `goalPendingReply` and sets `goalAwaitingJudge`. It does not nudge and does not request review.
- A review card with either PR field is not an agent-review candidate and is not auto-approved.
- `SESSION_START_PROTOCOL` is the only G24 change. No new card role field.

## Open Questions

- None. D1, D4, and D10 are locked. W6 roles and W7 delivery stay out.
