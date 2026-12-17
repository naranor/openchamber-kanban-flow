## ADDED Requirements

### Requirement: Link unlink preserve goal fields

`linkCardParent` and `unlinkCardParent` MUST preserve goal, tenant, and pin fields on both cards.

#### Scenario: Link preserves goal

- **WHEN** two cards are linked and the child had `goal: true`
- **THEN** the child still has `goal: true` after the link
