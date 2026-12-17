## ADDED Requirements

### Requirement: Idle activity triggers goal judge path without auto columns

Live session projections MUST continue to paint `activity`/`outcome` without moving columns on session end. For goal cards, an idle transition (and mount catch-up) MUST trigger the guest goal judge path defined in `goal-loop` when reply is non-empty and unread. Match status MUST suppress further judge. Heartbeat MUST NOT trigger judge.

#### Scenario: Session completed outcome does not auto-done a goal card

- **WHEN** a goal card’s session reports `outcome: 'completed'`
- **THEN** the card column is unchanged until an explicit board command runs
