# Apply: kanban-06-card-assignee

**Change**: `kanban-06-card-assignee`
**Iteration**: `1`
**Applied at**: `2026-12-04 17:30`
**Executor**: `openspec-sff`

---

## Workspace

- **Worktree**: `none (branch kanban-06-card-assignee, no git worktree)`
- **Branch**: `kanban-06-card-assignee`

---

## Commits

- **Range**: `none (implementation commit follows)`
- **Count**: `0` (Phase B specs commit `f1f1cbe` precedes implementation)

---

## Implementation Summary (TDD Red/Green Log)

- **0 Pre-flight**: Verified branch `kanban-06-card-assignee` (no worktree), clean working tree except untracked `.cursor/rules/simple-cli-commands.mdc`, and baseline `bun test` (`362 pass`, `0 fail` across 18 files).
- **1 Domain** (`tests/cardAssigneeDomain.test.ts`, `src/domain/board.ts`, `src/domain/index.ts`):
  - Red: `bun test tests/cardAssigneeDomain.test.ts` failed on import resolution (`0 pass, 1 fail`: `clearCardAssignee` missing from `src/domain/index.ts`).
  - Green: Added optional `assigneeProjectId?: string`, `SetCardAssigneeInput`, `ClearCardAssigneeInput`, `withoutAssignee`, `setCardAssignee` (blank `projectId` -> `Project id is required` before missing card -> `Card not found: <id>`; verbatim `projectId`; key/reference/column preservation; immutability; idempotent repeats), and `clearCardAssignee` in `src/domain/board.ts` and exported them from `src/domain/index.ts`. Verified `8 pass, 0 fail`, `typecheck` exit 0, `lint` exit 0.
- **2 Store serialization and validation** (`tests/cardAssigneeStore.test.ts`, `src/store/boardRepository.ts`):
  - Red: `bun test tests/cardAssigneeStore.test.ts` failed (`1 pass, 5 fail`: missing `assigneeProjectId` validation, canonical ordering, and round-trip).
  - Green: Extended `parseTaskCard` (`'assigneeProjectId' in raw` non-empty trimmed string stored verbatim; invalid shapes throw `Invalid task record: malformed fields` before top-level `userLabel`) and `serializeBoardState` (canonical key after `comments` only when defined, keeping slice 4/5 boards byte-identical) in `src/store/boardRepository.ts`. Targeted 5 test files -> `83 pass, 0 fail`, `typecheck` exit 0, `lint` exit 0.
- **3 Test support** (`tests/support/dom.ts`, `tests/support/host.ts`, `tests/support/panel.ts`, `tests/surface.test.ts`):
  - Updated `UNUSED_HANDLERS`, `seedCard` (5th arg `assigneeProjectId?`), `FakeHost`/`fakeHost` (`projectsListeners`, `unsubscribeCalls`, `nextOnProjects`, `emitProjects`, `onProjects`, `listProjects`), `rendererSpy` (`projectStates`, `setProjects`), `panelButton`/`panelAllButtons` (filtered outside `section.card-assignee`), and assignee panel helpers (`assigneeSection`, `assigneeTrigger`, `assigneeTriggerText`, `openAssignee`, `assigneeOptionLabels`, `pickAssignee`, `assigneeButton`, `assigneeButtons`), plus `onProjects` in `tests/surface.test.ts`. Full `bun test` -> `376 pass, 0 fail` across 20 files.
- **4 Host project subscription** (`tests/hostProjects.test.ts`, `src/host/projects.ts`, `src/host/index.ts`):
  - Red: `bun test tests/hostProjects.test.ts` failed on import resolution (`0 pass, 1 fail`: `PROJECTS_LOAD_ERROR_MESSAGE` missing from `src/host/index.ts`).
  - Green: Created `src/host/projects.ts` (`PROJECTS_LOAD_ERROR_MESSAGE = 'Failed to load projects'`, `ProjectsState`, `subscribeHostProjects`, direct `host.onProjects` call without `typeof` guard, defensive cloning, sync vs async delivery, sync throw / async rejection error clearing, idempotent cancel before/after resolve) and exported via `src/host/index.ts`. Verified `10 pass, 0 fail`, `lint` exit 0.
- **5 Assignee commands and ready wiring** (`tests/assigneeCommand.test.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`):
  - Red: `bun test tests/assigneeCommand.test.ts` failed (`0 pass, 12 fail`: `onSetCardAssignee` missing, `onProjects` ordering, `projects.ts` import guard).
  - Green: Extended `BoardHandlers` (`onSetCardAssignee`, `onClearCardAssignee`) and minimal `setProjects` bridge in `src/ui/surfaceRenderer.ts`; wired `subscribeHostProjects` cancellation/startup before `loadBoard` and `onSetCardAssignee`/`onClearCardAssignee` via `applyAndSave` (keeping one `saveBoard(` call) in `src/ui/boardReady.ts`. Targeted tests `12 pass`, full `bun test` -> `398 pass, 0 fail` across 22 files, `typecheck` exit 0, `lint` exit 0.
- **6.1–6.3 Styles, impacted tests, manifest & CSS** (`tests/assigneeStyles.test.ts`, `tests/manifest.test.ts`, `tests/createCard.test.ts`, `tests/commentPanel.test.ts`, `tests/moveButtons.test.ts`, `package.json`, `panel/style.css`):
  - Red: `6.1` `tests/assigneeStyles.test.ts` -> `3 pass, 6 fail` (CSS rules missing); `6.2` 4 impacted files -> `77 pass, 4 fail`.
  - Green: Added `"capabilities": ["sessions"]` in `package.json` and `.card-assignee*` rules in `panel/style.css`. `tests/manifest.test.ts` (`1 pass`), `tests/assigneeStyles.test.ts` (`9 pass`), `typecheck` exit 0, `lint` exit 0.
- **6.4a Static assignee UI** (`tests/assigneePanel.test.ts`, `src/ui/surfaceRenderer.ts`):
  - Red: `tests/assigneePanel.test.ts` -> `1 pass, 4 fail`.
  - Green: Added `AssigneeView`, `DetailState` (`assigneeBusy`, `assigneeError`, `holdsDrafts`, `beginEdit`), `projects`, `assigneeView`, `cloneProjects`, `projectsEqual`, `selectPlaceholder`, `removeRendered()` single disposal, store-only `setProjects`, `buildSelectProps`, `paintAssigneeNotes`, `paintAssigneeSection`, and stubs. Targeted 5 files -> `109 pass`, full `bun test` -> `413 pass, 0 fail` across 24 files, `typecheck` exit 0, `lint` exit 0.
- **6.4b Interactive commands & lifecycle** (`tests/assigneePanelCommand.test.ts`, `src/ui/surfaceRenderer.ts`):
  - Red: `tests/assigneePanelCommand.test.ts` -> `0 pass, 8 fail`.
  - Green: Replaced stubs with `runAssigneeCommand`, `submitAssign`, `submitUnassign`. Targeted 3 files -> `69 pass`, full `bun test` -> `421 pass, 0 fail` across 25 files, `typecheck` exit 0, `lint` exit 0.
- **6.4c In-place `setProjects` sync, disposal & focus/scroll** (`tests/assigneePanelSync.test.ts`, `src/ui/surfaceRenderer.ts`):
  - Red: `tests/assigneePanelSync.test.ts` -> `2 pass, 6 fail`.
  - Green: Extended `setProjects` with `syncAssigneeView` (updating via `selectHandle.update`, or disposing/remounting `mountSelect` and re-appending `button.oc-sdk-btn` when disabled with an open `.oc-sdk-popup`, plus replacing only assignee note nodes). Verified `8 pass, 0 fail`, full `bun test` -> `429 pass, 0 fail` across 26 files, `typecheck` exit 0, `lint` exit 0.
- **7 Full run, format, build, check** (`panel/main.js`, `panel/page.js`):
  - Ran `bun run format`, `bun run build` (updated `panel/main.js` and `panel/page.js`), and `bun run check` (`format:check`, `lint`, `typecheck`, `test` `429 pass, 0 fail, 2845 expect() calls across 26 files`, `build`, `verify:manifest` `Package is ready to add in Settings → Extensions.`) — exit 0 with zero diagnostics.

---

## Deviations

- **From `openspec/goals/hermes-kanban-board/*` (`"sessions"` capability in slice 6)**:
  - `package.json` declares `openchamber.contributes.capabilities: ["sessions"]` in slice 6 rather than deferring to slice 10 because `HostClient.onProjects` requires `"sessions"` per `@openchamber/sdk` and each slice declares the minimum capability it actually uses (`AGENTS.md`). Goal documents under `openspec/goals/` remain unedited.
- **From `plan.md` during test execution (`MutationObserver` microtask drain)**:
  - Under `happy-dom`, `await settle()` (`setTimeout(resolve, 0)`) flushes microtasks into the `MutationObserver` callback before `observer.takeRecords()` runs, leaving `takeRecords()` empty even when mutations occurred. In `tests/assigneePanelSync.test.ts`, the observer callback collects records into `seen` and `drain()` reads `[...seen.splice(0), ...observer.takeRecords()]`, asserting `0` mutations on equal `ProjectsState` and `> 0` on changed states.
- **Configs and suppressions**:
  - Zero edits to `tsconfig.json`, `biome.json`, or existing spec/goal baseline files; zero suppression comments (`biome-ignore`, `@ts-ignore`, `@ts-expect-error`); zero `--no-verify`; zero unapproved limits or implicit fallbacks.

---

## Downstream Obligations

- **Goal documents**: `openspec/goals/hermes-kanban-board/*` remain unedited; deviations from `brainstorm.md`, `proposal.md`, `design.md`, and `queue.md` entries 9, 10, and 16 are recorded here and in `design.md`.
- **Slice 7 (`kanban-07-board-filters`)**: Assignee filter MUST read `ProjectsState` and compare `card.assigneeProjectId`.
- **Slice 9 (`kanban-09-board-persistence`)**: Narrows `queue.md` item 9 explicitly — MUST log assign/unassign events only when `card.assigneeProjectId` actually changed relative to the pre-command stored board (no event for idempotent no-op re-assign or clearing an already unassigned card).
- **Slice 10 (`kanban-10-card-session-start`)**: Takes manifest baseline `['sessions']` from living `board-columns` spec and adds only `"prompt"` (so manifest then expects `['sessions', 'prompt']`); adds `assigneeSessionId?: string` beside `assigneeProjectId` on `TaskCard`; extends `withoutAssignee` in `clearCardAssignee` and `src/store/boardRepository.ts` to clear and persist both; checks `card.assigneeProjectId` against the host project list on "Start"; preserves `assigneeSessionId` on `setCardAssignee` per `queue.md` item 6 and defines Start/open behavior when the stored session belongs to another project.
- **Slice 16 (`kanban-16-live-board`)**: `queue.md` entry 16's prerequisite "`sessions` of slice 10" is already satisfied by slice 6.
- **Slices 17, 19, 25**: Resolve project names to `GuestProject.id` via `ProjectsState` (slices 17/25) and reuse `setCardAssignee` (slices 19/25).

---

## Tasks

- **Completed**: `19 of 20` checkboxes (`0.1` through `7.3` ticked; `7.4` performs explicit branch commit)
- **Remaining**: `7.4`

---

## Next step

Complete `verify.md`, run `openspec validate --all --json`, tick `7.3` and `7.4`, and make the explicit implementation commit on `kanban-06-card-assignee`.
