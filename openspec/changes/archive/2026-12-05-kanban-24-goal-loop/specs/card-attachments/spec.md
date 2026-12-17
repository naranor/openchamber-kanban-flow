## ADDED Requirements

### Requirement: Attachments preserve goal fields

Attach and remove attachment commands MUST preserve goal, tenant, and pin fields on the card.

#### Scenario: Attach preserves goal

- **WHEN** a file is attached to a card with `goal: true`
- **THEN** the card still has `goal: true`
