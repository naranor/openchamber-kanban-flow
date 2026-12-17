## ADDED Requirements

### Requirement: Hotspot file card description update in expand

The second step of `ensureHotspotFileCard` expand MUST call domain `updateCard` on the created or mapped id with `title` equal to `path`, `description` equal to `path`, and `priorityText` equal to `''`. No other card fields are set by this expand.

#### Scenario: Description matches title

- **WHEN** expand completes for `path: 'lib/x.ts'`
- **THEN** the resulting task has `title` and `description` both `lib/x.ts`