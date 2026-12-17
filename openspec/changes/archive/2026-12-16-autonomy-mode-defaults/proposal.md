## Why

Autonomous mode needs four board fields set before the dispatcher and review path run unattended. Owners must type them by hand today, which is easy to mistype and leaves no shared “turn autonomy on” action. The owner locked an explicit autonomy profile with approved values; product code must apply that profile on demand without inventing create-board defaults or writing a project id.

## What Changes

**Autonomy profile apply**
- From: Owner types `maxConcurrentRunning`, `waitingInputPollSeconds`, `dispatchFailureLimit`, and `reviewPolicy` manually; no named profile.
- To: Explicit `applyAutonomyProfile` writes those four fields to the owner-approved values (`5`, `10`, `3`, `agent-review`) and leaves `defaultProjectId` unchanged.
- Reason: Opt-in autonomy without breaking empty-board = off.
- Impact: Non-breaking. New command, service apply type, settings-dialog control.

**Unset project stays manual**
- From: Unset `defaultProjectId` already means no board default project.
- To: Profile apply MUST NOT write `defaultProjectId`. Until the owner sets it, model-backed steps that need a project stay owner-driven.
- Reason: Owner decision A on project; env-specific id.
- Impact: Non-breaking documentation and tests.

**README autonomous section**
- From: Lists five fields and unset meaning; no digits.
- To: Also names the autonomy-profile apply action and that it does not set the project; still no digits.
- Reason: Operators need the enable path without embedding sample numbers.
- Impact: Non-breaking docs + existing no-digit test stays green.

## Capabilities

### New Capabilities

- `autonomy-profile`: Owner-approved profile payload, `applyAutonomyProfile` domain/service/UI contract, and the rule that project is not written.

### Modified Capabilities

- `board-persistence`: Add `applyAutonomyProfile` to `BoardCommand` / events timeline as needed for the new primitive.
- `board-service`: Add `applyAutonomyProfile` to `APPLY_TYPES` and wire validation.
- `board-dispatcher` or `board-filters` / surface: settings dialog gains the apply control (exact living spec that owns the dispatcher strip).
- `autonomy-chain`: README section also documents the profile apply action while remaining digit-free.

## Impact

- Domain: profile constant, `applyAutonomyProfile`, board command/event wiring.
- Service: one new apply type and input validation.
- UI: button in board-settings dispatcher section; drafts refresh from saved board after apply.
- Tests: domain + service + UI/README assertions against the profile constant.
- No createEmptyBoard change. No worktree. No push.
