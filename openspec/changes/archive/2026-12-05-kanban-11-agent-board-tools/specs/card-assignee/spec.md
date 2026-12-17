## MODIFIED Requirements

### Requirement: Card assignee commands

`BoardHandlers` MUST include `onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>` and `onClearCardAssignee(cardId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the shared private `applyAndSave` helper alongside create, edit, move, comment, user-label, dependency, filter, and session-start commands: wait behind the surface queue `tail`, reject with `Host is not ready` if `latestHost` is unset, `POST /v1/apply` with `{ type: 'setCardAssignee', input: { id: cardId, projectId } }` or `{ type: 'clearCardAssignee', input: { id: cardId } }` (no guest `nowIso`; service injects `nowIso`), applying `applyBoardCommand` emission rules for `card.assigned` and `card.unassigned`, and after apply resolves, when `host === latestHost` increment the load token by one and call `renderer.setEvents(nextEvents)` when present; in every case `applyAndSave` MUST resolve `outcome.board`.

Both commands MUST apply against the current service document, MUST persist `card.assigned`/`card.unassigned` to the service event log only when `card.assigneeProjectId` actually changes (keeping idempotent repeats as board-only updates with `[]` events), MUST reject with any read/domain/apply failure without advancing the load token or calling `renderer.setEvents`, MUST NOT stall subsequent queued commands, and MUST operate identically on both panel and page. Open guests MUST reload on `kanban-flow.board-changed`. `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites.

#### Scenario: Assign and unassign commands persist once under board key

- **WHEN** the service document holds card `a` (unassigned), `onSetCardAssignee('a', 'proj-1')` runs with service clock `'2026-12-04T05:00:00.000Z'`, then `onSetCardAssignee('a', 'proj-2')` runs, and then `onClearCardAssignee('a')` runs (and in another run `clearCardAssignee` clears a card that also had `assigneeSessionId: 'ses-1'`)
- **THEN** each mutating call persists service events (`card.assigned` without `previousProjectId`, `card.assigned` with `previousProjectId: 'proj-1'`, `card.unassigned` with `previousProjectId: 'proj-2'` — and `previousSessionId: 'ses-1'` when a session existed) and board state once via apply, updates `renderer.setEvents` when events append, returns the updated `BoardState`, and never uses guest `storage.set` after migrate

#### Scenario: Idempotent repeats still write once with updated timestamp

- **WHEN** `onSetCardAssignee('a', 'p1')` runs on card `a` already assigned `p1`, and `onClearCardAssignee('a')` runs on unassigned card `a`
- **THEN** each call resolves, apply updates board state once with `updatedAtIso` equal to service-injected `nowIso`, emits `[]` events for idempotent assign/unassign, and does not call `renderer.setEvents`

#### Scenario: Command failures do not write or stall queue

- **WHEN** a command fails with a read rejection, `projectId` is `'   '` -> `Project id is required`, card `'a'` is missing, service apply rejection, or oversize rejection, and a valid command is queued immediately after
- **THEN** the load token stays unchanged on failure and the subsequently queued command still executes and applies successfully

#### Scenario: Assignee commands share the surface queue

- **WHEN** `onCreateCard('todo', 'c')` and then `onSetCardAssignee('a', 'p1')` are called before the first apply settles
- **THEN** applies run in queue order on this surface, and the service document holds both card `c` (`card.created`) and `a.assigneeProjectId === 'p1'` (`card.assigned`)

#### Scenario: Earlier load does not overwrite and overlapping cross-surface writes follow last save

- **WHEN** a load starts, `onSetCardAssignee` or `onClearCardAssignee` succeeds, and the earlier load settles
- **THEN** the earlier load calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`
- **WHEN** the panel and page both apply assignee changes through the service
- **THEN** the service document reflects serialized applies without guest storage last-writer-wins

#### Scenario: Single save site, direct projects import, and injected clock

- **WHEN** `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** `src/ui/boardReady.ts` contains exactly zero `saveBoard(`, board mutation apply wires omit guest `nowIso`, imports `subscribeHostProjects` from `../host/projects.ts` (not `../host/index.ts`), `src/ui/surfaceRenderer.ts` imports `ProjectsState` only via `import type` from `../host/projects.ts`, and neither `cardEvents.ts` nor `formatTime.ts` touches storage or imports `../host/index.ts`