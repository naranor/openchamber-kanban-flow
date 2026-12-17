## Why

Each earlier wave proves one slice. Nothing holds the whole path from a task to one result in the origin session while the board UI stays closed. This change adds that contract, one fake-host acceptance test, the failure cases the goal names, and a README section for the settings a person must set. It does not add another behavior wave.

## What Changes

**Acceptance contract**
- From: W1–W7 each have their own scenarios. No spec requires the chain in one run.
- To: capability `autonomy-chain` requires task graph, decompose, start, review, join, and one origin done turn with the UI closed, plus turn failure, a thrown start, orchestrator resolve, and a quiet restart.
- Reason: The goal queue names this the last wave.
- Impact: non-breaking. No new command, tool, or setting.

**Operator documentation**
- From: README has no autonomous-mode section.
- To: README names the five board fields the owner must set and the already-specified meaning of unset, with no recommended number.
- Reason: Autonomous mode is configuration, not a default.
- Impact: documentation only.

## Capabilities

### New Capabilities

- `autonomy-chain`: Closed-UI acceptance of task → card graph → decompose → start → execute → review → join → origin delivery, including the named failure cases and the owner-set settings list.

### Modified Capabilities

- None.

## Impact

`tests/autonomyE2e.test.ts` and `README.md`. The test calls the existing service apply, session-event, and dispatcher ports. No change under `src/`. No worktree. No push. No ninth wave.
