## ADDED Requirements

### Requirement: Goal loop is boardSlug scoped

All goal last-reply, apply, and judge in-flight state MUST be scoped by `boardSlug`. Only the selected board on a mounted surface MUST run catch-up/turn judge. Switching selection MUST abandon in-flight generate without late apply and MUST keep persisted pending on the prior board’s cards.

#### Scenario: Other board is not judged

- **WHEN** the selected slug is `default` and a goal card is `running` only on board `other`
- **THEN** the open surface does not call `generateText` for that other-board card
