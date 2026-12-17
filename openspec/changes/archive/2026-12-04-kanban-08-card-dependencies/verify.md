# Verify: kanban-08-card-dependencies

**Change**: `kanban-08-card-dependencies`
**Verified at**: `2026-12-04 20:36`
**Iteration**: `1`
**Verifier**: `openspec-sff`

Result: `bun run check` exited 0 (`biome format --check .`, `biome lint --error-on-warnings .`, `tsc --noEmit`, `bun test`: 550 pass, 0 fail, 3962 `expect()` calls across 40 files, `bun run build`: `panel/main.js` & `panel/page.js`, `verify:manifest`: `Package is ready to add in Settings → Extensions.`).

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
openspec validate kanban-08-card-dependencies --json -> exit 0, valid: true, totals: items 1, passed 1, failed 0 (19 non-blocking long-requirement WARNINGs)
openspec validate --all --json -> exit 0, valid: true, totals: items 10, passed 10, failed 0 (change 1/1, specs 9/9; non-blocking long-requirement WARNINGs only)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Groups `0`–`6` and `7.1`–`7.3` ticked (`20 of 21`); `7.4` executes the explicit branch commit immediately after verification.

---

## 3. Delta Spec Sync State (Pre-Merge)

| Capability | Sync status | Notes |
| --- | --- | --- |
| `card-dependencies` | ✗ pending archive/merge | New capability; `openspec/specs/card-dependencies/spec.md` created during Phase D archive + `## Purpose` fix |
| `card-move` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-move/spec.md` during Phase D |
| `board-columns` | ✗ pending archive/merge | Delta merged into `openspec/specs/board-columns/spec.md` during Phase D |
| `board-filters` | ✗ pending archive/merge | Delta merged into `openspec/specs/board-filters/spec.md` during Phase D |
| `card-editing` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-editing/spec.md` during Phase D |
| `card-comments` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-comments/spec.md` during Phase D |
| `card-assignee` | ✗ pending archive/merge | Delta merged into `openspec/specs/card-assignee/spec.md` during Phase D |

---

## 4. Design / Specs Coherence Spot Check

| Design item | Design description | Specs counterpart | Gap |
| --- | --- | --- | --- |
| Edge representation & queries | `TaskCard.parentIds?: readonly string[]`, `CLOSED_COLUMNS`, `LinkCardParentInput`, `UnlinkCardParentInput`, `ChildProgress`, `isClosedColumn`, `parentCardsOf`, `openParentsOf`, `childCardsOf`, `childProgressOf` | `card-dependencies`: `Domain dependency links and graph queries`; `board-columns`: `Empty board document` | None |
| Cycle DFS & link/unlink rules | Iterative frame-stack `{ card, nextIndex }` DFS (`findDependencyCycle`, `linkCardParent`), 6-step link order, 3-step unlink order, D3a/D4 `todo <-> ready` transitions | `card-dependencies`: `Domain dependency links and graph queries` | None |
| `moveCard` gates & cascades | `OPEN_PARENT_GATED_COLUMNS` (`done`/`review`) check direct open parents; `open <-> closed` cascades direct `todo <-> ready` after validating all direct children's `parentIds` | `card-move`: `Domain function moveCard` | None |
| Store graph integrity & format | Per-task `parseParentIds` (`Invalid task record: malformed fields`) before `validateDependencyGraph` (`Invalid board payload in storage`), canonical last key `parentIds`, slice 1–7 byte identity | `card-dependencies`: `Dependency storage persistence and graph integrity`; `board-columns`: `Board storage load` | None |
| Dependency commands & queue | `onLinkCardParent` / `onUnlinkCardParent` in `BoardHandlers`, single `applyAndSave` / `saveBoard(` site in `src/ui/boardReady.ts` | `card-dependencies`: `Dependency link and unlink commands` | None |
| Dependency UI, tile progress & CSS | `src/ui/cardDependencies.ts`, `section.card-dependencies`, `.board-card-children` (`N/M`), `DetailState` `dependencyBusy`/`dependencyError`/`holdsDrafts`, `paintDetail` pre-validation, CSS without `--*`/`px`, source purity | `card-dependencies`: `Card dependency panel UI, tile progress counter, and source purity` + `Dependency styles`; `board-columns` / `card-editing` / `card-comments` / `card-assignee` / `board-filters` | None |

**Drift warnings**:

- Non-blocking: D3a, D4, and `7e6970b` UI spec-sync adjustments are explicitly documented in `design.md` and `apply.md`; `openspec/goals/hermes-kanban-board/*` remain unedited; unapproved limit recommendations stay out of code/config per `no-unapproved-limits.mdc`.

---

## 5. Implementation Signal

- [x] Working tree scoped cleanly to `src/`, `tests/`, `panel/`, and `openspec/changes/kanban-08-card-dependencies/` (`.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, and `.openspec.yaml` remain untracked and excluded)
- [ ] Push: `N/A — push forbidden`

**Commit range**: `c79fdd3` (specs) + pending `7.4` implementation commit on `kanban-08-card-dependencies`

---

## Post-Archive `## Purpose` Text (Phase D on `master`)

- `openspec/specs/card-dependencies/spec.md`:
  `Cards on a board can link acyclic parent-child dependencies stored on kanban-flow.board, enforce direct open-parent completion/review gates with todo/ready status cascades, and display child completion progress and bidirectional link management across both panel and page surfaces.`

(Existing main specs `board-columns`, `board-filters`, `card-assignee`, `card-comments`, `card-editing`, and `card-move` retain their established `## Purpose` sections.)

---

## Requirement & Scenario Coverage Matrix

### card-dependencies

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain dependency links and graph queries | All 9 (`Barrel exports the dependency API`, `isClosedColumn truth table`, `Query helpers throw on missing card or dangling parent`, `findDependencyCycle returns prerequisite-ordered path or null`, `Link adds ordered parent, demotes ready child to todo, and preserves unrelated statuses and keys`, `Link validation order`, `Cycle detection paths, dangling ancestor handling, and diamond DAG determinism`, `Unlink decision matrix and validation order`, `Existing domain commands preserve or omit parentIds and queries read board.tasks`) | `tests/cardDependenciesDomain.test.ts` (9 tests), `src/domain/board.ts`, `src/domain/index.ts` |
| Dependency storage persistence and graph integrity | All 3 (`Dependency persistence round trip and canonical key order`, `Malformed parentIds on deserialize fail loudly before board checks`, `Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs`) | `tests/cardDependenciesStore.test.ts` (3 tests), `src/store/boardRepository.ts` |
| Dependency link and unlink commands | All 3 (`Queued link and unlink commands persist once and bump load token`, `Failed dependency commands never write on domain or oversize errors and keep queue running`, `Cross-surface stale cycle and already-removed unlink fail loudly on reload`) | `tests/cardDependenciesCommand.test.ts` (3 tests), `src/ui/boardReady.ts` |
| Card dependency panel UI, tile progress counter, and source purity | All 3 (`Parents, Add parent candidates, Children N/M, and bidirectional removal across both surfaces`, `Dangling parent on renderBoard throws without fallback`, `Dependency busy, error lifecycle, edit/close preservation, and source purity`) | `tests/cardDependenciesPanel.test.ts` (7 tests), `tests/cardDependenciesSource.test.ts` (2 tests), `src/ui/cardDependencies.ts`, `src/ui/surfaceRenderer.ts` |
| Dependency styles | `Dependency styles` | `tests/cardDependenciesStyles.test.ts` (2 tests), `panel/style.css` |

### card-move

| Requirement | Scenarios Covered | Evidence |
| --- | --- | --- |
| Domain function moveCard | All 15 (12 existing incl. `Check order` -> open direct parent, plus `Direct open parents reject moves to done and review`, `Moves to archived and open columns stay ungated`, `Closing parent promotes eligible todo children and reopening demotes ready children`) | `tests/cardMove.test.ts` (17 tests), `tests/cardDependenciesDomain.test.ts`, `src/domain/board.ts` |
| Move prompt | All 16 (incl. `Open-parent gate errors display in move prompt and cascaded children repaint` and `Dangling parent on child blocks move or cascade`) | `tests/movePrompt.test.ts`, `tests/cardMove.test.ts`, `tests/cardDependenciesPanel.test.ts` |
| Move buttons | All 6 (`Buttons for the other seven columns`..`Buttons are disabled while busy` aligned with `mountSelect` `'Choose column'`) | `tests/moveButtons.test.ts`, `tests/createCard.test.ts` |
| Move follows renders and loads | All 6 (incl. `Dependency command results keep open prompt and paint over load error`) | `tests/movePrompt.test.ts`, `tests/cardDependenciesPanel.test.ts` |
| Move command | All 12 (10 existing + `Open-parent gate rejection never writes` and `Close cascade persists in one write`) | `tests/moveCommand.test.ts` (17 tests), `src/ui/boardReady.ts` |

### board-columns, board-filters, card-editing, card-comments, card-assignee

| Capability | Modified Requirements & Evidence |
| --- | --- |
| `board-columns` | `Empty board document`, `Board storage load`, `Column headings` (`Card tile footer renders facts in order including child progress`), `All columns stay on one row` (`27`/`28`/`29` + linked `Remove` controls) — `tests/createCard.test.ts`, `tests/boardPolish.test.ts`, `tests/cardDependenciesStore.test.ts`, `tests/surface.test.ts` |
| `board-filters` | `Board filter bar DOM and sync lifecycle` (`Dependency links and child counts read board.tasks across hidden and archived cards`) — `tests/cardDependenciesPanel.test.ts`, `tests/boardFiltersPanel.test.ts` |
| `card-editing` | `Detail panel` (`section.card-dependencies` order, `holdsDrafts`), `Panel follows loads` (`Load keeps dependency busy and error`, `Escape holds panel on dependencyBusy and closes on dependencyError alone`) — `tests/cardDependenciesPanel.test.ts`, `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, `tests/cardDetail.test.ts` |
| `card-comments` | `Comment feed and composer UI` (`formatCommentTime` + `title`, non-blocking `Add parent` / `Remove`), `Comment drafts and paint-time reset` (`dependencyBusy`/`dependencyError`) — `tests/commentPanel.test.ts`, `tests/boardPolish.test.ts`, `tests/cardDependenciesPanel.test.ts` |
| `card-assignee` | `Assignee selector and unassign UI` (`setProjects` leaves `section.card-dependencies` untouched, keeps `.board-card-children`, non-blocking with `Add parent`/`Remove`) — `tests/assigneePanel.test.ts`, `tests/assigneePanelCommand.test.ts`, `tests/cardDependenciesPanel.test.ts` |

---

## Overall Decision

- [x] ✅ PASS — ready for `7.4` implementation commit and Phase D merge + archive into `master`.
