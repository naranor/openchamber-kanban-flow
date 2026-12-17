## Why

The dispatcher starts nothing until a person sets `maxConcurrentRunning`, and a ready card without a project never starts. Both states are silent, so an agent cannot tell a missing cap from a missing project, an open parent, or a future schedule. W1 already rejects a ready create that omits the project. This change adds the board default from D5=C and makes those idle reasons visible.

## What Changes

**Default project**
- From: `BoardState` has no default project. Agent ready-create without `assigneeProjectId` throws `Project is required to create a ready card`. Claim preflight throws `Project is required to start`.
- To: optional `defaultProjectId`. Agent ready-create uses the agent id, else that default, else the same rejection. Claim stamps the default onto a ready card that still has no project before preflight.
- Reason: D5=C and the acceptance case (cap + default, card without project starts).
- Impact: non-breaking for boards that omit the key. Agent create behavior changes only when the default is set.

**Idle reasons**
- From: unset `maxConcurrentRunning` returns from `prepareNextClaim` with no prepared claim and no reason.
- To: `explainDispatchIdle` plus board UI and `kanban_diagnostics`. Unset cap text is `Dispatcher is off: maxConcurrentRunning is unset`.
- Reason: G13 and the G27 base.
- Impact: non-breaking. `maxConcurrentRunning` gains no default. `APPLY_TYPES` stays 41.

**Orchestrator protocol**
- From: the protocol says this version has no board default project.
- To: the protocol describes default-project resolution and `kanban_diagnostics`.
- Reason: the model must not be told the default does not exist.
- Impact: exact `ORCHESTRATOR_PROTOCOL` string changes. Worker session prompt does not gain that text.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `board-dispatcher`: default project on dispatcher settings, claim stamps it, idle report.
- `board-persistence`: round-trip `defaultProjectId`; omit when unset; reject a blank or non-string value.
- `agent-board-tools`: `kanban_diagnostics` reads the idle report. Protocol text the list tool quotes is updated via `session-start`.
- `session-start`: exact `ORCHESTRATOR_PROTOCOL` string. The constant is specified there, so the delta cannot live only on the three queue specs.
- `agent-project-catalog`: drop the living sentence that says there is no board default. The catalog stays in-memory and is not that setting.

## Impact

- `src/domain/board.ts`, `src/domain/agentGraph.ts`, `src/domain/dispatchIdle.ts`, `src/domain/index.ts`
- `src/service/dispatcher.ts`, `src/service/app.ts`
- `src/store/boardRepository.ts`
- `src/plugin/intakeTools.ts` (protocol copy plus the new tool)
- `src/ui/boardDispatcherSettings.ts`, `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`
- Tests for domain, store, dispatcher, service, plugin, and settings UI
- Living specs listed above. No new apply type. No cap default. No worktree.
