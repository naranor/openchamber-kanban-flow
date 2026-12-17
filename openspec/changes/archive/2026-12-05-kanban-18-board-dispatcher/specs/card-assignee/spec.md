## ADDED Requirements

### Requirement: Stale release omits session while preserving project

`releaseStaleDispatchClaim` MUST preserve `assigneeProjectId` and MUST omit `assigneeSessionId`. Clear/set assignee commands MUST preserve `scheduledAtIso` and `dispatchFailureCount` when present. Setting or clearing assignee on a `ready` card MUST enqueue a claim+stale dispatcher wake.

#### Scenario: Stale keeps project clears session

- **WHEN** stale release runs on a running card with project `p1` and session `s1`
- **THEN** the ready card still has `assigneeProjectId: 'p1'` and omits `assigneeSessionId`
