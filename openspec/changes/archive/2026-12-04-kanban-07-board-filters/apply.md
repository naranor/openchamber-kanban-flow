# Apply: kanban-07-board-filters

**Change**: `kanban-07-board-filters`
**Iteration**: `1`
**Applied at**: `2026-12-04 19:20`
**Executor**: `openspec-sff`

---

## Workspace

- **Worktree**: `none (branch kanban-07-board-filters, no git worktree)`
- **Branch**: `kanban-07-board-filters`

---

## Commits

- **Range**: `none (implementation commit follows)`
- **Count**: `0` (Phase B specs commit `d2aa710` precedes implementation)

---

## Implementation Summary (TDD Red/Green Log)

- **0 Pre-flight**: Verified branch `kanban-07-board-filters` (branched from clean green `master` `7e6970b`, no worktree), spec commit `d2aa710`, and baseline `bun test` (`0` failures).
- **1 Domain** (`tests/boardFiltersDomain.test.ts`, `src/domain/board.ts`, `src/domain/index.ts`):
  - Red: `bun test tests/boardFiltersDomain.test.ts` failed with `SyntaxError` (missing `columnTitle` export in `src/domain/index.ts`).
  - Green: Added `BoardFilters`, `SetBoardFiltersInput`, optional `filters?: BoardFilters` on `BoardState`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters` (`matchesArchiveFilter`, `matchesSearchFilter`, `matchesAssigneeFilter`), and `visibleCardsInColumn` in `src/domain/board.ts`, keeping `createEmptyBoard()` without `filters`, `cardsInColumn` unfiltered, and all seven existing domain commands preserving `board.filters`. Exported new types and functions in `src/domain/index.ts`. Verified `9 pass, 0 fail`, `typecheck` exit `0`, `lint` exit `0`.
- **2 Store serialization and validation** (`tests/boardFiltersStore.test.ts`, `src/store/boardRepository.ts`):
  - Red: `bun test tests/boardFiltersStore.test.ts` failed (`2 pass, 5 fail`: missing `filters` round-trip, strict allowlist/type/empty checks, and blank in-memory serialize guard).
  - Green: Added `parseBoardFilters` and `serializeBoardFilters` in `src/store/boardRepository.ts` (strict allowlist `search` / `assigneeProjectId` / `showArchived`, validation order after `userLabel`, canonical key order `tasks`, `userLabel`, `filters`, slice 4 & slice 6 byte identity when filters unset). Verified `7 pass, 0 fail`, full `bun test` green, `typecheck` exit `0`, `lint` exit `0`.
- **3 Test support** (`tests/support/dom.ts`, `tests/support/host.ts`, `tests/support/panel.ts`, `tests/assigneePanelSync.test.ts`):
  - Added `ALL_ZERO_HEADINGS` and `onSetBoardFilters` in `tests/support/dom.ts`, `boardWithFilters` in `tests/support/host.ts`, all `section.board-filters` helpers in `tests/support/panel.ts`, and scoped all six `watchFocusoutRemoval` `.oc-sdk-select` queries in `tests/assigneePanelSync.test.ts` to `assigneeSection(root)`. Ran `bun run format` and full `bun test` (`0` failures).
- **4 Board filter command** (`tests/boardFiltersCommand.test.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`):
  - Red: `bun test tests/boardFiltersCommand.test.ts` failed (`1 pass, 4 fail`: `onSetBoardFilters` missing on `BoardHandlers` / `boardReady`).
  - Green: Added `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>` to `BoardHandlers` in `src/ui/surfaceRenderer.ts` and wired `onSetBoardFilters: (input) => applyAndSave((board) => setBoardFilters(board, input))` via the single `applyAndSave` / `saveBoard(` helper in `src/ui/boardReady.ts`. Verified `5 pass, 0 fail`, full `bun test` green, `typecheck` exit `0`, `lint` exit `0`.
- **5 Filter bar styles & `surfaceRenderer` purity baseline** (`tests/boardFiltersStyles.test.ts`, `panel/style.css`):
  - Red: `bun test tests/boardFiltersStyles.test.ts` failed (`3 pass, 12 fail`: `.board-filters*`, `.board-columns + .card-move`, and drawer margin rules missing in `panel/style.css`).
  - Green: Extended `@media (min-width: 40rem)` drawer margin selector list (`#root:has(> .card-detail) > .board-filters, #root:has(> .card-detail) > .board-columns, #root:has(> .card-detail) > .card-move`) and added `.board-filters*` (`color: var(--oc-error-text)` on `.board-filters-host-error` and `.board-filters-error`, `white-space: pre-line` on `.board-filters-error`) and `.board-columns + .card-move` in `panel/style.css` without `--` definitions, `px` tokens, or touching `#root` `padding: 12px`. Verified `15 pass, 0 fail`, full `bun test` green, `typecheck` exit `0`, `lint` exit `0`.
- **6.0–6.3 UI, projections, async lifecycle, `setProjects` sync & parity**:
  - `6.0` Red: Updated `ZERO_HEADINGS` in `tests/support/dom.ts` and all seven impacted suites (`tests/surface.test.ts`, `tests/createCard.test.ts`, `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, `tests/movePrompt.test.ts`, `tests/boardPolish.test.ts`, `tests/boardAccess.test.ts`) -> observed `18 fail, 134 pass` across 7 files on default 7 columns, filter bar buttons, and root `Move to Archived` prompt.
  - `6.1a` / `6.1b`: Created `tests/boardFiltersSource.test.ts` and Part 1 of `tests/boardFiltersPanel.test.ts` (observed red failures), then created `src/ui/boardFilters.ts` (`mountBoardFilters`, `syncBoardFilters`, `disposeBoardFilters`) and updated `src/ui/surfaceRenderer.ts` (`removeBoardBody()`, `filterView` outside `handles`, `paint()` / `paintSwitcher()` / `paintColumn()` via `visibleColumns` and `visibleCardsInColumn`, `paintMove` param rename to `title` + root prompt mount via `columnTitle`). Full `bun test` `502 pass, 0 fail` across 34 files, `typecheck` exit `0`, `lint` exit `0`.
  - `6.2`: Extended `tests/boardFiltersPanel.test.ts` (Part 2 — interactive commands, out-of-order `searchSeq`, `handleEscape` empty-Search guard, blank project id real command, non-destructive reset, no auto-clear, per-owner errors, generation guard) -> observed `7 fail, 4 pass` -> implemented full async filter state and `handleEscape` guard in `src/ui/surfaceRenderer.ts`. Full `bun test` `509 pass, 0 fail` across 34 files, `typecheck` exit `0`, `lint` exit `0`.
  - `6.3`: Extended `tests/boardFiltersPanel.test.ts` (Part 3 — `setProjects` sync before `detail === null`, `window.MutationObserver` zero-mutation equality check, popup-disable remount, `outerHTML` parity, single disposal + balanced `window` `resize`/`scroll` listeners, `focus()`/`scrollIntoView()` checks, `panel` & `page` parity + reload persistence) -> observed `3 fail, 13 pass` -> wired `this.syncFiltersInPlace()` in `SurfaceRenderer.setProjects` right after `this.refreshCardMeta()`. Full `bun test` `514 pass, 0 fail` across 34 files, `typecheck` exit `0`, `lint` exit `0`.
- **7 Full run, format, build, check** (`panel/main.js`, `panel/page.js`):
  - Ran `bun run format`, `bun run build` (rebuilt `panel/main.js` and `panel/page.js`), and `bun run check` (`format:check`, `lint`, `typecheck`, `test` `514 pass, 0 fail, 3434 expect() calls across 34 files`, `build`, `verify:manifest` `Package is ready to add in Settings → Extensions.`) — exit `0`.

---

## Manifest & Deviations

- **Manifest**: `openchamber.contributes.capabilities` stays `['sessions']` (no `package.json` manifest change).
- **Deviations**:
  - From `openspec/goals/hermes-kanban-board/queue.md` entry 1: the initial 8-column unfiltered default view described in entry 1 is superseded for default rendering by `queue.md` line 9 and entry 7 (7 default columns; `archived` hidden until `showArchived: true`). Goal documents remain unedited.
  - From `openspec/goals/hermes-kanban-board/queue.md` entry 9 (narrowed, matching slice 6): `setBoardFilters` is per-keystroke view-state without a card and MUST NOT append event-log entries in slice 9.
  - Zero deviation from `queue.md` entry 7 itself.
  - Master commit `7e6970b` UI polish deviations against archived specs (`renderError(message, onRetry)`, `nav.board-switcher`, header dot/aria, card footer, single `mountSelect` for `Move to`, localized comment timestamps, fixed right drawer, `#root` Escape/focus) are recorded in `design.md`; `openspec/specs/` stays untouched until Phase D archive.
- **Open Unapproved Recommendation (`no-unapproved-limits.mdc`)**:
  - A search input debounce timer or queue-depth bound is recommended (especially before or during slice 11 `host.serviceRequest`), because every search keystroke currently runs a full `applyAndSave` round trip. Not installed (`every keystroke = one applyAndSave`) without explicit user approval.
- **Configs and Suppressions**:
  - Zero edits to `tsconfig.json`, `biome.json`, or `package.json`; zero suppression comments; zero `--no-verify`; zero unapproved limits or implicit fallbacks.

---

## Downstream Obligations

- **Goal documents**: `openspec/goals/hermes-kanban-board/*` remain unedited.
- **Slices 8, 11, 17, 18, 25**: Non-view domain pickers, dependency links, child counters, agent tools, and dispatchers MUST read `board.tasks` / `cardsInColumn`, NEVER `visibleCardsInColumn` or `matchesBoardFilters`.
- **Slice 9 (`kanban-09-board-persistence`)**: Narrow `queue.md` entry 9 so `setBoardFilters` does not write event-log entries.
- **Slice 11 (`kanban-11-host-service`)**: Migrate `onSetBoardFilters` to a dedicated host-service command alongside card commands; preserve and validate `filters` using canonical `parseBoardFilters` / `serializeBoardState` rules.
- **Slice 15 (`kanban-15-multi-board`)**: Persist `filters` per board document (`kanban-flow.board`).
- **Slice 16 (`kanban-16-live-board`)**: Decide how incoming live updates apply remote `filters` to open surfaces; preserve active `searchDraft` without closing open `card-detail` or `card-move` panels.
- **Slices 17, 18, 20 (board settings)**: Do NOT put board settings inside `BoardFilters` (strict key allowlist rejects unknown keys); add any new top-level keys explicitly to `deserializeBoardState` and `serializeBoardState`.
- **Slice 19 (`kanban-19-bulk-card-actions`)**: Use `visibleCardsInColumn` as the single source of visible cards and define selection behavior when active filters or bulk archive hide selected cards.
- **Slice 22 (`kanban-22-tenant-filter`)**: Extend `BoardFilters`, `parseBoardFilters`, `serializeBoardState`, and `matchesBoardFilters`'s predicate pipeline with `tenant` (`null` clear convention).

---

## Tasks

- **Completed**: `18 of 19` checkboxes (`0.1` through `7.3` ticked; `7.4` executes the explicit branch commit)
- **Remaining**: `7.4`

---

## Next step

Tick `7.4` and execute the explicit staged implementation commit on branch `kanban-07-board-filters`, then merge and archive on `master` in Phase D.
