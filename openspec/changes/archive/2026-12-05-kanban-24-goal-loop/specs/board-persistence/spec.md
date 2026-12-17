## ADDED Requirements

### Requirement: Persist goal fields and goal events

Parse/serialize MUST round-trip goal fields after pin in canonical order and MUST reject malformed goal types with `Invalid task record: malformed fields`. Event kinds MUST include:

- `card.goal_judged` with `cardId`, `verdict`, `reason`, and `replyHash`
- `card.goal_judge_pending` with `cardId`
- `card.goal_continue_failed` with `cardId` and `replyHash`

Those events MUST be append-only with contiguous `seq`. Card timeline labels MUST name the goal judge / pending / continue-failed events. `CardUpdatedField` MUST include `goal` and `goalMoveLimit`.

#### Scenario: Round-trip goal fields

- **WHEN** a board document with `goal: true`, `goalMoveLimit: 3`, and a lowercase reply hash is serialized and parsed
- **THEN** those fields are present unchanged
