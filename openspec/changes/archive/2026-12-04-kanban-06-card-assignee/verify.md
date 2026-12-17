# Verify: kanban-06-card-assignee

**Change**: `kanban-06-card-assignee`
**Verified at**: `2026-12-04 17:32`
**Iteration**: `1`
**Verifier**: `openspec-sff`

Result: `bun run check` exited 0 (`biome format --check .`, `biome lint --error-on-warnings .`, `tsc --noEmit`, `bun test`: 429 pass, 0 fail, 2845 `expect()` calls across 26 files, `bun run build`: `panel/main.js` & `panel/page.js`, `verify:manifest`: `Package is ready to add in Settings → Extensions.`).

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
openspec validate kanban-06-card-assignee --json -> totals: items 1, passed 1, failed 0 (15 non-blocking long-requirement WARNINGs)
openspec validate --all --json -> totals: items 8, passed 8, failed 0 (change 1/1, specs 7/7; non-blocking long-requirement WARNINGs only)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Groups `0`–`6` and `7.1`–`7.3` ticked (`19 of 20`); `7.4` executes the explicit branch commit immediately after verification.

---

## 3. Delta Spec Sync State (Pre-Merge)

| Capability | Sync status | Notes |
| --- | --- | --- |
| `card-assignee` | ✗ pending archive/merge | New capability; `openspec/specs/card-assignee/spec.md` created during Phase D archive + `## Purpose` fix |
| `board-columns` | ✗ pending archive/merge | Delta merged into `openspec/specs/board-columns/spec.md` during Phase D |
| `card-editing` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-editing/spec.md` during Phase D |
| `card-move` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-move/spec.md` during Phase D |
| `card-comments` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-comments/spec.md` during Phase D |

---

## 4. Design / Specs Coherence Spot Check

| Design item | Design description | Specs counterpart | Gap |
| --- | --- | --- | --- |
| Manifest capability | `openchamber.contributes.capabilities: ["sessions"]` | `board-columns`: `All columns stay on one row` + manifest check | None |
| Domain assignee API | `setCardAssignee`, `clearCardAssignee`, `withoutAssignee`, verbatim `projectId`, immutability | `card-assignee`: `Domain card assignee functions` | None |
| Store round-trip & order | Canonical key order after `comments`, non-empty trimmed check, slice 4/5 byte identity | `board-columns`: `Board storage load` | None |
| Host project adapter | `src/host/projects.ts`, direct `host.onProjects`, sync vs async, defensive cloning, idempotent cancel | `card-assignee`: `Host project subscription adapter` | None |
| Ready wiring & queue | Start subscription before `loadBoard` without awaiting; single `saveBoard(` via `applyAndSave` | `board-columns`: `Column headings`; `card-assignee`: `Card assignee commands` | None |
| Assignee UI & in-place sync | `section.card-assignee` order, 5 placeholders, `Unassign`, `syncAssigneeView` popup-close remount, single disposal, zero renderer `focus`/`scrollIntoView` | `card-assignee`: `Assignee selector and unassign UI` + `Assignee styles` | None |

**Drift warnings**:

- Non-blocking: `openspec/goals/hermes-kanban-board/*` remain unedited while `"sessions"` moves from slice 10 to slice 6, and slice 9 narrows event logging to state-changing assign/unassign commands (`design.md` / `apply.md`).

---

## 5. Implementation Signal

- [x] Working tree scoped cleanly to `src`, `tests`, `panel`, `package.json`, `openspec/changes/kanban-06-card-assignee` (`.cursor/rules/simple-cli-commands.mdc` kept untracked and excluded)
- [ ] Push: `N/A — push forbidden`

**Commit range**: `f1f1cbe` (specs) + pending `7.4` implementation commit on `kanban-06-card-assignee`

---

## Requirement & Scenario Mapping

### card-assignee

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Domain card assignee functions | All 7 scenarios (`Set assignee stores project id verbatim and updates timestamp`, `Clear assignee removes only assigneeProjectId key`, `Validation errors and check order`, `Works on all eight columns including archived and idempotent repeats`, `Inputs stay immutable and no domain length limit applies`, `Existing card commands preserve or omit assigneeProjectId`, `Barrels export the assignee API`) | `tests/cardAssigneeDomain.test.ts` (all 8 tests), `src/domain/board.ts`, `src/domain/index.ts` |
| Host project subscription adapter | All 5 scenarios (`Sync ready snapshot skips synthetic loading state`, `Async registration emits loading then maps snapshots and clones entries`, `Sync throw and async rejection report error without retry`, `Registration rejects after snapshot clears retained projects`, `Cancel before, after, and on late rejection`) + no `typeof host.onProjects` guard | `tests/hostProjects.test.ts` (all 10 tests), `src/host/projects.ts`, `src/host/index.ts` |
| Card assignee commands | All 5 scenarios (`Assign and unassign commands persist once under board key`, `Idempotent repeats still write once with updated timestamp`, `Command failures do not write or stall queue`, `Assignee commands share the surface queue`, `Earlier load does not overwrite and overlapping cross-surface writes follow last save`, `Single save site, direct projects import, and injected clock`) | `tests/assigneeCommand.test.ts` (all 12 tests), `src/ui/boardReady.ts` |
| Assignee selector and unassign UI | All 6 scenarios (`Section placement and all five explicit select placeholders`, `Retained projects, loading-to-ready assigned transition, empty-option unassign, and verbatim host options`, `Picking a project and unassigning manage busy state and handle errors`, `In-place setProjects sync matches full paint, preserves drafts, skips equal states, and closes popup on disable`, `Edit mode, close/reopen, gone card, load error, and both surfaces`, `Renderer source rules, no renderer focus or scroll calls, and tile minimalism`) + single `selectHandle` disposal & window listener balance | `tests/assigneePanel.test.ts` (5 tests), `tests/assigneePanelCommand.test.ts` (8 tests), `tests/assigneePanelSync.test.ts` (8 tests), `tests/assigneeStyles.test.ts` (source guards), `src/ui/surfaceRenderer.ts` |
| Assignee styles | `Assignee styles` (all 6 `.card-assignee*` rule blocks, zero `--name:` definitions or `px` values) | `tests/assigneeStyles.test.ts` (6 CSS tests), `panel/style.css` |

### board-columns

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Empty board document | `Empty document` (`assigneeProjectId` absent on `TaskCard` until assigned), `Drag helper is gone` | `tests/cardAssigneeDomain.test.ts`, `tests/domain.test.ts` |
| Board storage load | Existing scenarios + `Comments and label round trip` (`assigneeProjectId` verbatim & canonical order) + `Malformed assignee project id` + `Malformed user label and check order` + `Slice 4 payload stays compatible` | `tests/cardAssigneeStore.test.ts` (6 tests), `tests/commentStore.test.ts`, `tests/domain.test.ts`, `tests/assigneeCommand.test.ts`, `src/store/boardRepository.ts` |
| Column headings | Existing scenarios + `Project subscription starts before load without blocking ready` (subscription starts before `storage.get`, repeated `ready(host)` cancels prior subscription & emits `{ status: 'loading', projects: [] }`, `ready` settles with `loadBoard` even on stalled/failing `onProjects`) | `tests/assigneeCommand.test.ts`, `tests/surface.test.ts`, `src/ui/boardReady.ts` |
| All columns stay on one row | Existing scenarios + `Only the allowed controls` (23 unset / 24 labeled / +1 `Unassign` when assigned, edit mode omits `card-assignee`) + `Style rules stay` (`capabilities: ['sessions']` & zero session/worktree/listProjects calls in `src/**/*.ts`) | `tests/createCard.test.ts`, `tests/moveButtons.test.ts`, `tests/manifest.test.ts`, `tests/assigneeStyles.test.ts`, `package.json`, `bun run verify:manifest` |

### card-editing

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Detail panel | `section.card-assignee` after `div.card-detail-priority` before `div.card-detail-description`; `holdsDrafts` includes `assigneeBusy !== null`; `Edit` preserves `assigneeBusy`/`assigneeError` while clearing `detail.error`; `Edit` omits `section.card-assignee`; `Close` drops all state | `tests/assigneePanel.test.ts`, `tests/assigneePanelCommand.test.ts`, `tests/commentPanel.test.ts`, `tests/cardDetail.test.ts`, `tests/cardEditing.test.ts` |
| Panel follows loads | `Load keeps assignee busy and error`, gone card & load error drop `assigneeBusy`/`assigneeError`, 5 reset rules | `tests/assigneePanelCommand.test.ts`, `tests/cardDetail.test.ts`, `tests/commentPanel.test.ts` |

### card-move

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Move buttons | View mode `section.card-assignee` outside `panelAllButtons`, `an assigned card keeps the nine panel buttons and shows Unassign`, edit mode omits `card-assignee` | `tests/moveButtons.test.ts`, `tests/createCard.test.ts`, `tests/cardMove.test.ts` |
| Move follows renders and loads | `Assign result after a load error`, `Comment and label results keep the prompt` (incl. assign/unassign resolve & reject) | `tests/assigneePanelCommand.test.ts`, `tests/movePrompt.test.ts` |

### card-comments

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Comment feed and composer UI | `section.card-assignee` sits between priority and description; `section.card-comments` after `div.card-detail-move`; bidirectional non-blocking with `Assignee`/`Unassign`; `Send`/`Save name` errors surface across edit; `/blocked\|done\|archived/` absent | `tests/commentPanel.test.ts`, `tests/assigneePanelCommand.test.ts`, `tests/assigneeStyles.test.ts` |
| Comment drafts and paint-time reset | `holdsDrafts` includes `assigneeBusy !== null`; `assigneeError` alone does not hold card press; `Edit` preserves comment/name/assignee flags; load removal/error drops drafts and busy flags | `tests/assigneePanelCommand.test.ts`, `tests/commentPanel.test.ts` |

---

## Overall Decision

- [x] ✅ PASS — ready for `7.4` implementation commit and Phase D merge + archive into `master`.
