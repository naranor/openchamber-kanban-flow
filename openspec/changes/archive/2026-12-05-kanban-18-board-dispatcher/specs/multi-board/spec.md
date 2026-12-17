## ADDED Requirements

### Requirement: Dispatcher passes are boardSlug scoped

Dispatcher settings, claim, stale-release, and tick MUST operate per catalog entry. Cards MUST NOT be claimed across boards. Tick without `boardSlug` MUST skip archived boards.

#### Scenario: Tick skips archived board

- **WHEN** tick runs without slug and one board is archived
- **THEN** no claim or stale mutations run against the archived entry
