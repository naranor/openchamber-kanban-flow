## ADDED Requirements

### Requirement: Live session strip updates without destroying drafts

While card detail is open, updates to live session status for that card MUST rewrite only the session status presentation inside `section.card-session` (and card tile meta as required by live-board). Those updates MUST NOT dispose or remount comment, schedule, assignee, or other draft-bearing controls in the open detail.

#### Scenario: Open session button survives projection update

- **WHEN** detail shows Open session and a live projection refreshes activity text
- **THEN** Open session remains mounted and usable without a full detail remount
