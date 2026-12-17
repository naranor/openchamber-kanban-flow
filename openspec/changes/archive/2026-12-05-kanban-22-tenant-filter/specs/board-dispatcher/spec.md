## ADDED Requirements

### Requirement: Create demotion suppresses ready wake

A non-replay create that demotes requested `ready` to `todo` because an accepted parent is open MUST NOT enqueue a dispatcher claim+stale wake. A create that persists `ready` (only closed parents, or no parents) MUST wake as today. A keyed replay MUST NEVER wake.

#### Scenario: Demoted ready create does not wake

- **WHEN** create requests `ready` with an open parent and succeeds
- **THEN** the card is in `todo` and no claim+stale pass is enqueued for that apply

#### Scenario: Ready with closed parents still wakes

- **WHEN** create requests `ready` with only closed parents on a board with free capacity
- **THEN** a claim+stale pass is enqueued as today
