# Verify: kanban-07-board-filters

**Change**: `kanban-07-board-filters`
**Verified at**: `2026-12-04 19:22`
**Iteration**: `1`
**Verifier**: `openspec-sff`

Result: `bun run check` exited 0 (`biome format --check .`, `biome lint --error-on-warnings .`, `tsc --noEmit`, `bun test`: 514 pass, 0 fail, 3434 `expect()` calls across 34 files, `bun run build`: `panel/main.js` & `panel/page.js`, `verify:manifest`: `Package is ready to add in Settings → Extensions.`).

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
openspec validate kanban-07-board-filters --json -> exit 0, valid: true, totals: items 1, passed 1, failed 0 (23 non-blocking long-requirement WARNINGs)
openspec validate --all --json -> exit 0, valid: true, totals: items 9, passed 9, failed 0 (change 1/1, specs 8/8; non-blocking long-requirement WARNINGs only)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Groups `0`–`6` and `7.1`–`7.3` ticked (`18 of 19`); `7.4` executes the explicit branch commit immediately after verification.

---

## 3. Delta Spec Sync State (Pre-Merge)

| Capability | Sync status | Notes |
| --- | --- | --- |
| `board-filters` | ✗ pending archive/merge | New capability; `openspec/specs/board-filters/spec.md` created during Phase D archive + `## Purpose` update |
| `board-columns` | ✗ pending archive/merge | Delta merged into `openspec/specs/board-columns/spec.md` during Phase D + `## Purpose` update |
| `card-creation` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-creation/spec.md` during Phase D |
| `card-editing` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-editing/spec.md` during Phase D |
| `card-move` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-move/spec.md` during Phase D |
| `card-assignee` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-assignee/spec.md` during Phase D |
| `card-comments` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-comments/spec.md` during Phase D |
| `card-ordering` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-ordering/spec.md` during Phase D |

---

## 4. Design / Specs Coherence Spot Check

| Design item | Design description | Specs counterpart | Gap |
| --- | --- | --- | --- |
| Domain model & projections | `BoardFilters`, `SetBoardFiltersInput`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, `visibleCardsInColumn` | `board-filters`: `Domain board filter model and projections` | None |
| Store validation & canonical format | Strict `parseBoardFilters`, `serializeBoardFilters`, key order `tasks`, `userLabel`, `filters`, slice 4/6 byte identity | `board-columns`: `Board storage load` | None |
| Filter command & queue | `onSetBoardFilters` in `BoardHandlers`, single `applyAndSave` / `saveBoard(` site in `src/ui/boardReady.ts` | `board-filters`: `Board filter command` | None |
| Filter bar DOM, sync & `Escape` guard | `src/ui/boardFilters.ts`, `filterView` outside `handles`, `removeBoardBody()`, `handleEscape` ignores `.board-filters`, `setProjects` sync before `detail === null` | `board-filters`: `Board filter bar DOM and sync lifecycle` + `Board filter async lifecycle and error isolation` | None |
| Root move prompt & drawer layout | `paintMove` param `title`, root `section.card-move` after `.board-columns` when target hidden, `#root:has(> .card-detail)` drawer margins | `card-move`: `Move prompt`; `board-filters`: `Board filter styles` | None |
| Source purity & manifest | `boardFilters.ts` isolated from `surfaceRenderer.ts`; `surfaceRenderer.ts` clean of `/blocked\|done\|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `scrollIntoView`; `capabilities` stays `['sessions']` | `board-filters`: `Board filter source purity`; `board-columns`: `All columns stay on one row` | None |

**Drift warnings**:

- Non-blocking: `openspec/goals/hermes-kanban-board/*` stay unedited (`queue.md` entry 1 default view superseded by queue line 9 / entry 7; `queue.md` entry 9 narrowed to exclude `setBoardFilters`; search debounce / queue-depth limit carried as unapproved open recommendation per `no-unapproved-limits.mdc`). Master UI polish from `7e6970b` against earlier archived specs is documented in `design.md`.

---

## 5. Implementation Signal

- [x] Working tree scoped cleanly to modified/added `src/`, `tests/`, `panel/`, and `openspec/changes/kanban-07-board-filters/` (`.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, and `.openspec.yaml` remain untracked and excluded)
- [ ] Push: `N/A — push forbidden`

**Commit range**: `d2aa710` (specs) + pending `7.4` implementation commit on `kanban-07-board-filters`

---

## Post-Archive `## Purpose` Texts (Phase D on `master`)

- `openspec/specs/board-filters/spec.md`:
  `'A person narrows the visible board by text search, assignee project, and a show-archived switch; filters are stored in kanban-flow.board and never delete cards.'`
- `openspec/specs/board-columns/spec.md`:
  `'The panel and the page show one board: seven default statuses (eight with the archive filter on), heading counts of visible cards, cards per column, and a load of kanban-flow.board that never writes storage.'`

---

## Requirement & Scenario Coverage Matrix

### board-filters

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain board filter model and projections | All 6 (`Set board filters patches, canonicalizes, clears, and stays immutable`, `Blank assignee project id throws without mutating`, `Idempotence, empty patch, and no length limit`, `Visible columns and columnTitle`, `Search matches title and raw description case-insensitively without comments`, `Assignee, archive, and combined filter ordering`) | `tests/boardFiltersDomain.test.ts` (9 tests), `src/domain/board.ts`, `src/domain/index.ts` |
| Board filter command | All 4 (`Filter command patches stored board once under board key`, `Concurrent surface patches compose cleanly`, `Filter command failures do not write or stall queue`, `Queue sharing, stale load guard, and single save site`) | `tests/boardFiltersCommand.test.ts` (5 tests), `src/ui/boardReady.ts` |
| Board filter bar DOM and sync lifecycle | All 6 (`Filter controls, placeholders, and unmatched assignee note`, `Resetting filters restores prior visible cards without deletion`, `Toggle archived updates visible columns between seven and eight`, `Escape on empty Search keeps open layers intact`, `No auto-clear on card creation or move`, `In-place setProjects sync, zero mutation equality, outerHTML parity, and handle disposal`) | `tests/boardFiltersPanel.test.ts` (16 tests), `tests/boardAccess.test.ts`, `src/ui/boardFilters.ts`, `src/ui/surfaceRenderer.ts` |
| Board filter async lifecycle and error isolation | All 3 (`Search typing preserves input identity and handles out-of-order settle`, `Unrelated repaints preserve searchDraft while clear drops it`, `Per-owner error isolation, blank project id rejection, and stale generation guard`) | `tests/boardFiltersPanel.test.ts`, `src/ui/surfaceRenderer.ts` |
| Board filter source purity | `Both surfaces, cross-surface reload visibility, and source guards` | `tests/boardFiltersSource.test.ts` (3 tests), `tests/boardFiltersStyles.test.ts`, `tests/boardFiltersPanel.test.ts` |
| Board filter styles | `Filter styles` (all `.board-filters*`, `.board-columns + .card-move`, `#root:has(> .card-detail)` drawer rules, zero `--` / `px`, `#root` padding untouched) | `tests/boardFiltersStyles.test.ts` (15 tests), `panel/style.css` |

### board-columns

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Empty board document | `Empty document`, `Drag helper is gone` | `tests/boardFiltersDomain.test.ts`, `tests/domain.test.ts` |
| Board storage load | All 15 scenarios including `Slice 6 payload stays byte-identical`, `Filters round trip and canonical serialize`, `Malformed filters` | `tests/boardFiltersStore.test.ts` (7 tests), `tests/domain.test.ts`, `src/store/boardRepository.ts` |
| Column headings | All 10 scenarios including 7 default headings, 8 with `showArchived`, `Count without card nodes`, `board-filters` absent on pending/error | `tests/surface.test.ts`, `tests/boardPolish.test.ts`, `tests/boardAccess.test.ts`, `tests/boardFiltersPanel.test.ts` |
| Load error | All 5 scenarios including `filterSection(root)` null on `renderError` and `clear` | `tests/surface.test.ts`, `tests/boardAccess.test.ts`, `tests/boardFiltersPanel.test.ts` |
| All columns stay on one row | `Narrow width`, `No controls`, `Only the allowed controls` (26/27/27/28 + `showArchived` + `assigneeProjectId`), `Style rules stay` | `tests/createCard.test.ts`, `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, `tests/manifest.test.ts`, `tests/boardFiltersStyles.test.ts` |

### card-creation

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain function createCard | All 9 scenarios including `Board user label is preserved` & `filters` preservation | `tests/boardFiltersDomain.test.ts`, `tests/createCard.test.ts`, `src/domain/board.ts` |
| Create form | All 14 scenarios including 7 default `+` buttons, `Empty board has eight plus buttons` (`showArchived: true`), `Create a card` while filter excludes new card, dropping non-busy form on hidden column | `tests/createCard.test.ts`, `tests/boardFiltersPanel.test.ts` |

### card-editing

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain function updateCard | All 9 scenarios including `filters` preservation | `tests/boardFiltersDomain.test.ts`, `tests/cardDetail.test.ts` |
| Detail panel | All 15 scenarios (`section.board-filters` stays mounted in edit mode, view mode keeps `div.board-card-meta` and `div.card-detail-move`) | `tests/createCard.test.ts`, `tests/cardDetail.test.ts`, `tests/boardFiltersPanel.test.ts` |
| Panel follows loads | All 7 scenarios including keeping `section.card-detail` open when filter hides card | `tests/boardFiltersPanel.test.ts`, `tests/cardDetail.test.ts`, `tests/assigneePanelCommand.test.ts` |

### card-move

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain function moveCard | All 14 scenarios including `filters` preservation & `Source stays clean` | `tests/boardFiltersDomain.test.ts`, `tests/moveCommand.test.ts`, `tests/boardFiltersSource.test.ts` |
| Move prompt | All 15 scenarios including `Root prompt when target column is hidden and migration on archive toggle` | `tests/movePrompt.test.ts`, `tests/boardFiltersPanel.test.ts`, `tests/moveButtons.test.ts` |
| Move follows renders and loads | All 6 scenarios including filter command settlement preserving prompt | `tests/movePrompt.test.ts`, `tests/boardFiltersPanel.test.ts` |

### card-assignee

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain card assignee functions | All 7 scenarios including `Existing card commands preserve or omit assigneeProjectId` & `board.filters` | `tests/boardFiltersDomain.test.ts`, `tests/cardAssigneeDomain.test.ts` |
| Host project subscription adapter | All 5 scenarios | `tests/hostProjects.test.ts` |
| Assignee selector and unassign UI | All 6 scenarios including distinct `Filter by assignee` vs `Assignee` select, scoped `assigneeSection(root)`, `setProjects` sync | `tests/assigneePanel.test.ts`, `tests/assigneePanelCommand.test.ts`, `tests/assigneePanelSync.test.ts`, `tests/boardFiltersPanel.test.ts` |

### card-comments

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain comment and label functions | All 10 scenarios including `filters` preservation on `addComment` & `setUserLabel` | `tests/boardFiltersDomain.test.ts`, `tests/commentCommand.test.ts`, `tests/commentPanel.test.ts` |

### card-ordering

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Column order | All 8 scenarios including filtered `visibleCardsInColumn` ordering on both surfaces | `tests/boardFiltersDomain.test.ts`, `tests/surface.test.ts`, `tests/boardFiltersPanel.test.ts` |

---

## Overall Decision

- [x] ✅ PASS — ready for `7.4` implementation commit and Phase D merge + archive into `master`.
