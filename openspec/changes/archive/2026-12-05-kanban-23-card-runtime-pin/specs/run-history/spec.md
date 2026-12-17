## ADDED Requirements

### Requirement: Run-history oversize uses WithPin prompt

Session-start oversize and parent-handoff prompt scenarios MUST measure the assembled `buildSessionStartPromptWithPin` text (skills header included) against `GUEST_ATTACH_TEXT_MAX`. Living run-attempt open/close rules are otherwise unchanged.

#### Scenario: Skills header counted in oversize

- **WHEN** a card’s skills header plus living prompt body exceeds `GUEST_ATTACH_TEXT_MAX`
- **THEN** start bounds reject before host create and no open run attempt is written
