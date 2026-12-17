## ADDED Requirements

### Requirement: Request review then policy

`requestReview` MUST still require `running`, a non-blank summary, no open direct parents, and a non-blank `nowIso`. It MUST still write `workReport` and omit `reviewSummary` on entry to `review`. After that command is stored, the review-policy helper from `review-approval` MUST run before the response or the session-event follow-up is finished. Idle forced review MUST use the same helper. A goal card without `goalJudgeStatus: 'match'` MUST still fail `requestReview` with `Goal judge match required` before any policy helper.

#### Scenario: Work report is kept when auto-approve finishes

- **WHEN** policy is `auto-approve` and `requestReview` is applied with summary `built it` on a card with no PR field
- **THEN** the card in `done` has `workReport` `built it`

#### Scenario: Goal gate still runs first

- **WHEN** a running goal card has no match and `requestReview` is applied under `auto-approve`
- **THEN** the error is `Goal judge match required` and the column stays `running`
