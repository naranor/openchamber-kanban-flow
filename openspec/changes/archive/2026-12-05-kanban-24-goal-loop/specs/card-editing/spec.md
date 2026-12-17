## ADDED Requirements

### Requirement: UpdateCard optional goal fields

`UpdateCardInput` MUST allow optional `goal?: boolean | null` and `goalMoveLimit?: number | null`. When a key is absent, that field MUST be unchanged. When present, `null`/`false`/empty clears; `goal: true` stores `goal: true`; `goalMoveLimit` MUST be an integer ≥ 1 or clear. Clearing `goal` MUST omit all goal_* runtime fields and `goalMoveLimit` and MUST preserve `tenant` and pin fields. Human update MUST NOT set `goalMoveCount`, `goalJudgeStatus`, or hash fields. Both surfaces' detail MUST expose goal checkbox and optional move-limit for every status.

On successful `updateCard` that first sets `goal: true` for an already-`running` card with `assigneeSessionId`, the service MUST fetch `sessions.lastReply` and stamp `goalLastJudgedReplyHash` from a non-empty reply without generate; lastReply failure or empty reply MUST keep `goal: true` and omit hash.

#### Scenario: Absent goal keys preserve pin and tenant

- **WHEN** a card has `tenant`, pin, and `goal: true` and `updateCard` changes only title
- **THEN** tenant, pin, and goal fields remain unchanged

#### Scenario: Clear goal clears runtime

- **WHEN** `updateCard` sets `goal: null` on a card with count/status/hashes
- **THEN** all goal fields are omitted and tenant/pin remain
