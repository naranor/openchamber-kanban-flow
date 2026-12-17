## 1. Domain default project

- [x] 1.1 Add `defaultProjectId` to `BoardState` and `SetBoardDispatcherSettingsInput`. `setBoardDispatcherSettings` patches it. `createEmptyBoard` omits it. Export `resolveAgentAssigneeProject`.
- [x] 1.2 Use that resolver in `createCard` when `agentPlacement` is true, and in `createCardGraph` before `assertAgentCreateColumn`.
- [x] 1.3 Domain tests: agent ready uses default, explicit project wins, missing both rejects, todo does not inherit, blank default throws, graph node inherits.

## 2. Persistence

- [x] 2.1 Parse and serialize `defaultProjectId` after `nudgeMaxAttempts` and before `maxAttachmentBytes`. Reject a blank or non-string value with `Invalid board payload in storage`.
- [x] 2.2 Store test: round-trip `p1`, omit when unset, reject blank.

## 3. Claim stamp and idle report

- [x] 3.1 In `prepareNextClaim`, assign `defaultProjectId` and stamp `card.assigned` before preflight when the candidate has no project.
- [x] 3.2 Add `src/domain/dispatchIdle.ts` with `explainDispatchIdle` and export it from the domain barrel.
- [x] 3.3 Tests: cap + default starts a card without a project; unset cap prepares nothing; unset cap report message; missing project, open parent, and future schedule lines; default suppresses missing project.

## 4. Service and agent tool

- [x] 4.1 Accept `defaultProjectId` on the `setBoardDispatcherSettings` wire (`null` or non-blank string).
- [x] 4.2 Add `GET /v1/boards/:slug/dispatch-idle` using `options.nowIso`.
- [x] 4.3 Add `kanban_diagnostics` in `src/plugin/intakeTools.ts`. Update both `ORCHESTRATOR_PROTOCOL` copies. Do not change `APPLY_TYPES` length.
- [x] 4.4 Tests: unset cap tool line; blank slug; settings wire stores `p1` and clears with null; `APPLY_TYPES` stays 41.

## 5. Board UI

- [x] 5.1 Add the Default project field to dispatcher settings drafts, parse, save, and `boardReady` apply input.
- [x] 5.2 Paint `section.board-dispatch-idle` from `explainDispatchIdle` when reasons are non-empty.
- [x] 5.3 UI test: empty draft sends null; saved id redisplays; unset cap shows the idle section outside the settings dialog.

## 6. Check

- [x] 6.1 Run `bun test` and `bun run check`. Fix failures without weakening lint or adding a cap default.
