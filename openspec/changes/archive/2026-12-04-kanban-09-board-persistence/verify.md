# Verification Report — `kanban-09-board-persistence`

## Validation & Build Checks

- **`openspec validate kanban-09-board-persistence --json`:** Passed (`1/1` change valid, `0` errors; expected `>500 characters` warnings only).
- **`openspec validate --all --json`:** Passed (`11/11` items valid — `1` change + `10` living specs, `0` errors).
- **`bun run format`:** Exit `0` (`biome format --write .`, formatted `72` files).
- **`bun run build`:** Exit `0` (`src/panel.ts -> panel/main.js`, `src/page.ts -> panel/page.js`).
- **`bun run check`:** Exit `0`:
  - `biome format --check` & `biome lint --error-on-warnings .`: `72` files clean, `0` warnings/errors
  - `tsc --noEmit`: `0` diagnostics
  - `bun test`: `579 pass, 0 fail, 4560 expect() calls` across `46` files
  - `bun run build` + `check-guest.ts` (`verify:manifest`): `"Package is ready to add in Settings → Extensions."`, `package.json` `capabilities` unchanged at `["sessions"]`

## Requirement & Scenario Coverage Matrix

| Spec / Requirement | Implementation | Verified By |
| --- | --- | --- |
| `board-persistence` — Pure domain event model and `applyBoardCommand` | `src/domain/events.ts`, `src/domain/index.ts` | `tests/boardPersistenceDomain.test.ts` (`6 pass, 90 expect()`) |
| `board-persistence` — Two-key store persistence, strict validation, 64 KiB guard, rollback | `src/store/boardRepository.ts`, `src/store/index.ts` | `tests/boardPersistenceStore.test.ts` (`6 pass, 177 expect()`) |
| `board-persistence` — Command queue and two-key load readiness | `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts` (`setEvents`) | `tests/boardPersistenceCommand.test.ts` (`4 pass, 89 expect()`) |
| `board-persistence` — Card event timeline UI, shared formatter, styles, purity | `src/ui/formatTime.ts`, `src/ui/cardEvents.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`, `panel/{main,page}.js` | `tests/boardPersistenceStyles.test.ts` (`2 pass`), `tests/boardPersistenceSource.test.ts` (`2 pass`), `tests/boardPersistencePanel.test.ts` (`4 pass`) |
| `board-columns` (MODIFIED `Board storage load`, `Column headings`, `Load error`, `All columns stay on one row`) | `src/store/boardRepository.ts`, `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts` | `tests/surface.test.ts`, `tests/boardPersistenceCommand.test.ts`, `tests/boardPersistenceStyles.test.ts`, `tests/boardPersistenceSource.test.ts` |
| `card-creation` (MODIFIED `Create command`) | `src/ui/boardReady.ts` | `tests/createCard.test.ts` |
| `card-editing` (MODIFIED `Edit command`, `Detail panel`, `Panel follows loads`) | `src/ui/boardReady.ts`, `src/ui/cardEvents.ts`, `src/ui/surfaceRenderer.ts` | `tests/editCommand.test.ts`, `tests/cardDetail.test.ts`, `tests/boardPersistencePanel.test.ts` |
| `card-move` (MODIFIED `Move command`) | `src/ui/boardReady.ts`, `src/domain/events.ts` | `tests/moveCommand.test.ts`, `tests/movePrompt.test.ts`, `tests/moveButtons.test.ts` |
| `card-comments` (MODIFIED `Comment and label commands`, `Comment feed and composer UI`) | `src/ui/boardReady.ts`, `src/ui/formatTime.ts`, `src/ui/surfaceRenderer.ts` | `tests/commentCommand.test.ts`, `tests/commentPanel.test.ts`, `tests/boardPersistencePanel.test.ts` |
| `card-assignee` (MODIFIED `Domain card assignee functions`, `Card assignee commands`) | `src/domain/events.ts`, `src/ui/boardReady.ts` | `tests/assigneeCommand.test.ts`, `tests/assigneePanelCommand.test.ts`, `tests/assigneePanel.test.ts` |
| `card-dependencies` (MODIFIED `Dependency link and unlink commands`) | `src/domain/events.ts`, `src/ui/boardReady.ts` | `tests/cardDependenciesCommand.test.ts`, `tests/cardDependenciesPanel.test.ts` |
| `board-filters` (MODIFIED `Board filter command`) | `src/domain/events.ts`, `src/ui/boardReady.ts` | `tests/boardFiltersCommand.test.ts` |

## Post-Archive `## Purpose` Text for `openspec/specs/board-persistence/spec.md`

Exact replacement text for the `TBD` `## Purpose` section created by `openspec archive kanban-09-board-persistence --yes`:

```markdown
## Purpose

Two-key board persistence combining `kanban-flow.board` with an append-only `kanban-flow.events` journal, pure `applyBoardCommand` and `eventsForCard` domain rules, strict event validation, 64 KiB guards with compare-before-restore rollback, two-key `boardReady` hydration, and a read-only card event timeline in `section.card-detail`.
```
