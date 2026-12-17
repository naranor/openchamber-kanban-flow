## Why

Cards in `ready` can already hold an assigned OpenChamber project, but users still cannot launch a worktree session from the board or jump back into an active card's session. Implementing session start now completes the page-written `host.storage` feature set (`queue.md` slices 1–10) before slice 11 moves persistence to a host service, while resolving the cross-slice contracts deferred by slices 6, 8, and 9. Users can start a `ready` card into a new project worktree, transition it to `running`, and reopen that session from the card.

## What Changes

**Manifest capabilities and bundle outputs (`package.json`, `panel/`)**
- From: `openchamber.contributes.capabilities` declares `['sessions']`, and `src/` forbids calling `startSession` and `openSession`.
- To: `openchamber.contributes.capabilities` declares `['sessions', 'prompt']`, a dedicated host adapter (`src/host/sessions.ts`) wraps `host.startSession` and `host.openSession`, while `listProjects`, `listWorktrees`, and `listSessions` remain forbidden across `src/`. Tracked bundles `panel/main.js` and `panel/page.js` are rebuilt.
- Reason: `@openchamber/sdk` requires `sessions` and `prompt` to create a worktree session with an initial prompt and open an existing session.
- Impact: Additive capability declaration and bundle rebuild; non-breaking for existing stored boards.

**Card assignee and session state (`TaskCard`, domain, and store)**
- From: `TaskCard` holds only `assigneeProjectId`, `clearCardAssignee` strips only `assigneeProjectId`, and no card stores `assigneeSessionId`.
- To: `TaskCard` adds optional `assigneeSessionId` immediately after `assigneeProjectId` (before `parentIds`); `setCardAssignee` preserves any recorded `assigneeSessionId`; `clearCardAssignee` clears both `assigneeProjectId` and `assigneeSessionId` while keeping `columnId` untouched (`queue.md` entry 6); and store validation/serialization requires any stored `assigneeSessionId` to be non-blank and paired with `assigneeProjectId` while keeping slices 1–9 boards byte-identical when omitted.
- Reason: Prevents unreachable `Unassign` controls when a session is attached and honors slice 6's project-change rule.
- Impact: Additive `TaskCard` field; extends `clearCardAssignee`, `parseTaskCard`, and `serializeBoardState`.

**Session start command, open-parent gate, and two-key event log**
- From: No domain command or event starts a session; `card.unassigned` tracks only `previousProjectId`.
- To: Domain adds `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, and deterministic `buildSessionStartPrompt`; `applyBoardCommand` adds `startCardSession` (requiring `columnId === 'ready'`, no prior `assigneeSessionId`, matching `assigneeProjectId`, and `openParentsOf(board, id).length === 0` — an intentional extension over `queue.md` entry 10's minimal wording, aligned with entries 8, 13, 18 and `kanban-08` while leaving manual `moveCard` D3a ungated — emitting `card.session_started` and `card.moved` `ready -> running`); `card.unassigned` adds optional `previousSessionId` while keeping `previousProjectId` required; and `cardEvents.ts` formats both events.
- Reason: Protects worktree creation against unresolved parent dependencies and keeps the two-key audit log complete.
- Impact: Extends `BoardEvent`, `BoardCommand`, `boardRepository.ts`, and `cardEvents.ts`.

**Host session integration, non-blocking start, and UI session controls**
- From: Re-pressing an opened `div.board-card` in view mode is a no-op; `section.card-detail` has no session section.
- To:
  - `src/host/sessions.ts` validates request fields against exported SDK protocol bounds (`GUEST_ATTACH_*`) plus a local 1024-char mirror of `host.js` `projectId` validation without silent truncation, calls `host.startSession` (`providerId` `'kanban-flow'` from manifest `openchamber.id`, non-empty URI `kanban-flow://card/<encodeURIComponent(id.trim())>`, `worktree: true`, `navigation: 'preserve'`, pure prompt text), surfaces non-blocking warnings if `sent !== 'sent' || linked === false`, rejects `{ sessionId: null, failure }` loudly with retained `worktree.directory` and `branch`, and never retries automatically.
  - `src/ui/boardReady.ts` runs pre-flight (`ProjectsState` project match + domain checks + per-`HostClient` `WeakMap` in-flight lock), calls `host.startSession` outside `tail` so unrelated board mutations never stall, commits through an expected-host-checked single-site `applyAndSave` (surfacing any already-created `sessionId` and worktree details on open-panel commit errors), and runs `onOpenCardSession` behind `tail` using stored `assigneeSessionId` regardless of `ProjectsState` or subsequent project reassignment (`kanban-06` obligation).
  - `SurfaceRenderer` mounts `section.card-session` in view mode (after `section.card-assignee`, only when `columnId === 'ready' || assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined`), displays enabled/disabled `Start` (disabled with explicit project reason when unassigned or missing from `ProjectsState`; open-parent rejection displays on click in `.card-session-error`) or `Session: <id>` + `Open session` (across any column when `assigneeSessionId` is present), syncs in place on `setProjects`, blocks conflicting same-card mutations (`Assignee`, `Unassign`, `Move to`, `section.card-move` `Move`, drag-and-drop, `Add parent`, `Remove` via `ui.disabled` on `mountCardDependencies`) only while `sessionBusy === 'start'`, includes `sessionBusy !== null` in `holdsDrafts`, preserves session state across `Edit`/`Cancel`, styles `.card-session*` in `panel/style.css` without `px` or `--*`, and opens the session when re-pressing an opened view-mode `div.board-card` that holds `assigneeSessionId`.
- Reason: Keeps `section.card-detail` reachable on `panel` and full-screen `page` (where `openSession` closes the page), prevents stalling unrelated commands during 180s worktree creation, and exposes created worktree/session identifiers on host or open-panel Phase-3 failures (while dropping stale panel rejects on explicit `Close` or load errors per `detailId` contract).
- Impact: Extends `BoardHandlers`, `SurfaceRenderer`, `boardReady.ts`, `panel/style.css`, and test suites.

## Capabilities

### New Capabilities
- `session-start`: Start an OpenChamber worktree session from a `ready` card, validate SDK bounds and open-parent gates, persist `assigneeSessionId` and `running` transition, report host/partial/commit failures and non-fatal prompt/link warnings without auto-retry, style `.card-session*`, and open recorded sessions via `Open session` or repeat card press.

### Modified Capabilities
- `board-columns`: Add coupled `assigneeSessionId` (before `parentIds`) to `TaskCard` storage rules and canonical key order, include `startCardSession` in `applyAndSave`'s shared `saveBoard(` pipeline, reset `latestProjects` on repeated `ready(host)` and dispose `sessionView?.buttonHandle` on `paint()` in `Column headings`, update `capabilities` to `['sessions', 'prompt']`, permit `startSession`/`openSession` solely in `src/host/sessions.ts`, and include conditional `section.card-session` in allowed detail controls.
- `card-editing`: Extend repeat-press on an open view-mode `div.board-card` to call `onOpenCardSession` when `assigneeSessionId` is set (keeping unstarted cards no-op), include `detail.sessionBusy !== null` in `holdsDrafts`, preserve `sessionBusy`/`sessionError`/`sessionWarning` across `Edit`/`Cancel`, note the outside-`tail` host call during two-phase Start, and update view-mode section placement.
- `card-move`: Clarify `moveCard` preserves optional `assigneeSessionId`, exclude `section.card-session` from `panelButton`/`panelAllButtons` non-section counts while disabling `Move to` and same-card drag-and-drop when `detail.sessionBusy === 'start'`, and retain valid open move prompts when `onStartCardSession` resolves.
- `card-comments`: Update `holdsDrafts` and view-mode section order references to reflect `detail.sessionBusy !== null` and conditional `section.card-session` while keeping comment controls enabled during Start.
- `card-assignee`: Update `TaskCard` assignee rules so `setCardAssignee` preserves `assigneeSessionId`, `clearCardAssignee` strips both `assigneeProjectId` and `assigneeSessionId`, `setProjects` syncs `section.card-session` in place, and `Assignee`/`Unassign` disable only when `detail.sessionBusy === 'start'`.
- `card-dependencies`: Respect `detail.sessionBusy === 'start'` lock on same-card dependency mutations in view mode and note canonical `assigneeSessionId` key position before `parentIds`.
- `board-persistence`: Extend `BoardEvent`, `BoardCommand`, `applyBoardCommand`, `deserializeEventLog`, `serializeEventLog`, and `cardEvents.ts` with `startCardSession` / `card.session_started` and optional `previousSessionId` on `card.unassigned` (keeping `previousProjectId` required), and verify expected host before `saveBoard` in two-phase Start.

## Impact

- **Manifest & Bundles**: `package.json`, `panel/main.js`, `panel/page.js`, `panel/style.css`
- **Domain**: `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`
- **Store**: `src/store/boardRepository.ts`
- **Host**: `src/host/sessions.ts`, `src/host/index.ts`
- **UI**: `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardDependencies.ts`, `src/ui/cardEvents.ts`
- **Tests**: `tests/support/{dom,host,panel}.ts`, updates to `tests/manifest.test.ts`, `tests/boardPersistenceSource.test.ts`, `tests/assigneeStyles.test.ts`, `tests/boardPersistenceDomain.test.ts`, `tests/boardPersistenceStore.test.ts`, `tests/boardPersistenceCommand.test.ts`, `tests/boardPersistencePanel.test.ts`, `tests/cardAssigneeDomain.test.ts`, `tests/cardAssigneeStore.test.ts`, `tests/cardDependenciesDomain.test.ts`, `tests/assigneePanel.test.ts`, `tests/commentPanel.test.ts`, `tests/createCard.test.ts`, plus new unit and integration tests for `session-start`.
