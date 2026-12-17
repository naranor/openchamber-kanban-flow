## Context

W1 on master rejects agent create into `ready` when `assigneeProjectId` is missing (`assertAgentCreateColumn` in `src/domain/board.ts`). `createCardGraph` calls that assert before `createCard`. `prepareNextClaim` (`src/service/dispatcher.ts`) returns immediately when `maxConcurrentRunning` is unset and otherwise claims `listDispatchClaimCandidates` after `validateCardReadyToStart`. A missing project becomes a start failure (`Project is required to start`), which can park the card when `dispatchFailureLimit` is set. Dispatcher numbers already persist through `setBoardDispatcherSettings` and the board-settings dialog. The project catalog is process-local and is not a board field. `ORCHESTRATOR_PROTOCOL` is duplicated in `src/domain/board.ts` and `src/plugin/intakeTools.ts`. `APPLY_TYPES` length is 41.

## Goals / Non-Goals

**Goals:**

- Optional board default project. Empty means off. No invented project id.
- Resolution: agent-specified non-blank id, else `defaultProjectId` when set, else the existing ready-create rejection.
- Before claim, stamp that default onto a candidate that has no project, persist it, emit `card.assigned`, then run the existing preflight.
- Idle report for unset `maxConcurrentRunning`, missing project (after default resolution), open parent, and future `scheduledAtIso`. Same report on the board and on `kanban_diagnostics`.
- Unset cap tool text: `Dispatcher is off: maxConcurrentRunning is unset`.

**Non-Goals:**

- A default for `maxConcurrentRunning` or any other dispatcher number.
- Reporting "at capacity", repeated host failures, or child-wait beyond the existing open-parent message.
- A new apply type, a catalog write, or host `listProjects`.
- Changing human (non-`agentPlacement`) create. Those cards stay without a project until claim stamps the default.

## Decisions

1. **Field and command.** `BoardState.defaultProjectId?: string`, omitted when unset. `SetBoardDispatcherSettingsInput.defaultProjectId?: string | null`. `undefined` keeps the current value, `null` omits the key, a non-blank string is stored verbatim, a blank string throws `Default project id is required`. Wire: `null` or a non-blank string; a blank string is `400` `Invalid apply wire`. The settings UI sends `null` for an empty draft and does not send a blank string.
2. **Create resolution.** `resolveAgentAssigneeProject(board, columnId, requested)` returns a non-blank requested id unchanged. For `ready` only, a missing or blank request returns `defaultProjectId` when that trim is non-empty, otherwise the original request so `assertAgentCreateColumn` still throws `Project is required to create a ready card`. `createCard` applies this only when `agentPlacement` is `true`, before the assert. `createCardGraph` asserts with the resolved id and still passes the node through `createCard` with `agentPlacement: true`, which resolves again. Other columns do not gain a project.
3. **Claim stamp.** Inside the candidate loop, if `assigneeProjectId` is absent and `defaultProjectId` is set, `setCardAssignee` runs and a `card.assigned` event is stamped before `validateCardReadyToStart`. Candidates already exclude open parents and future schedules (`listDispatchClaimCandidates`). If the default is unset, the existing failure path stays, including failure-count and park.
4. **Idle report.** New `src/domain/dispatchIdle.ts`, exported from the domain barrel. `explainDispatchIdle(board, nowIso)` is pure. Codes and messages:
   - `dispatcher_off` / `Dispatcher is off: maxConcurrentRunning is unset` when the cap is unset (no `cardId`), even if `ready` is empty.
   - For each `ready` card in `cardsInColumn` order: `missing_project` / `Project is required to start` when the card has no project and the default will not fill it; `open_parent` / the existing `Cannot start card while direct parents are open: …` message; `future_schedule` / `Scheduled start is in the future` when `scheduledAtIso > nowIso` using the same string compare as claim selection.
   - A card that the default will fill does not get `missing_project`.
   - Order within a card: missing project, open parent, future schedule. No other codes.
5. **Surfaces.** `GET /v1/boards/:slug/dispatch-idle` uses the service `nowIso` clock, bearer auth, and the same unknown-board error as `GET /v1/document`. Body `{ reasons: [{ code, message, cardId? }] }`. Plugin `kanban_diagnostics` requires `boardSlug` and prints one line per reason: the off message alone, or `<cardId>: <message>`. The board paints `section.board-dispatch-idle` when `reasons` is non-empty, outside the settings dialog. Schedule comparisons in the panel use the wall clock at paint; domain tests pass `nowIso` in. Settings gain a `Default project` text field in the concurrency group with hint `Empty leaves the default project off`.
6. **Protocol.** Replace the "no board default project" sentence and add a `kanban_diagnostics` sentence. `buildSessionStartPrompt` still excludes `ORCHESTRATOR_PROTOCOL`. Both copies of the constant stay identical.
7. **Persistence.** Parse and serialize `defaultProjectId` after `nudgeMaxAttempts` and before `maxAttachmentBytes`. Present but not a non-blank string throws `Invalid board payload in storage`. Absent omits the key. `createEmptyBoard` does not set it.

## Risks / Trade-offs

- [Stamping the default then failing preflight for unfinished children leaves the project assigned and counts a start failure] → Same as any other preflight failure after a successful assign. The assign is the intended persist-before-claim.
- [Unset cap still records nothing and starts nothing] → The idle report is the signal. Do not start a session to "show" the reason.
- [At-capacity looks like "no idle reasons"] → Called out as deferred G27. Do not add a fifth code in this change.
- [Protocol string is specified on `session-start`, not only the three queue specs] → Delta that spec and `agent-project-catalog` so living specs do not keep the W1 "no default" sentences.

## Migration Plan

Existing documents omit `defaultProjectId` and keep current behavior. No storage migration. Rollback is reverting the commit; old readers that strip unknown keys would drop the field, which matches "unset".

## Open Questions

None. Cap-full and richer diagnostics stay out of W2.
