## ADDED Requirements

### Requirement: userLabel and comments are per selected board

`BoardState.userLabel` MUST remain a per-board field on the selected board’s document. `addComment`, `addAgentComment`, and `setUserLabel` apply paths MUST send required top-level `boardSlug` for the selected board. Comments on board A MUST use board A’s `userLabel` and MUST NEVER read board B’s label. Switching boards MUST show that board’s label state without copying labels across boards.

#### Scenario: Comment uses selected board label

- **WHEN** board `ops` has `userLabel` `Ann` and board `default` has no label, and the user comments on a card while `ops` is selected
- **THEN** apply uses `boardSlug: "ops"` and the comment author is `Ann`

#### Scenario: Label does not cross boards

- **WHEN** the user sets `userLabel` on `ops` then switches to `default`
- **THEN** `default` still has no `userLabel` unless set separately on `default`
