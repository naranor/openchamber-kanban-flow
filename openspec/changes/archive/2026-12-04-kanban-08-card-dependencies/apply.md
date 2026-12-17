# Apply: kanban-08-card-dependencies

**Change**: `kanban-08-card-dependencies`
**Iteration**: `1`
**Applied at**: `2026-12-04 20:35`
**Executor**: `openspec-sff`

---

## Workspace

- **Worktree**: `none (branch kanban-08-card-dependencies, no git worktree)`
- **Branch**: `kanban-08-card-dependencies`

---

## Commits

- **Range**: `none (implementation commit follows in 7.4)`
- **Count**: `0` (Phase B specs commit `c79fdd3` precedes implementation)

---

## Implementation Summary (TDD Red/Green Log)

- **0 Pre-flight**: Verified branch `kanban-08-card-dependencies` (branched from clean `master`, no worktree), spec commit `c79fdd3`, clean working tree (only allowed untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, and `.openspec.yaml` metadata files), and baseline `bun test` (`514 pass, 0 fail, 3434 expect() calls` across `34` files).
- **1 Domain** (`tests/cardDependenciesDomain.test.ts`, `tests/cardMove.test.ts`, `src/domain/board.ts`, `src/domain/index.ts`):
  - `1.1a` Red: Created `tests/cardDependenciesDomain.test.ts` Part 1 -> `bun test tests/cardDependenciesDomain.test.ts` failed with `SyntaxError: Export named 'childCardsOf' not found in module 'src/domain/index.ts'` (`0 pass, 1 fail`).
  - `1.1b` Red: Extended `tests/cardDependenciesDomain.test.ts` Part 2 (`linkCardParent`, `unlinkCardParent`, 8 existing command preservation) -> failed with same missing barrel export (`0 pass, 1 fail`).
  - `1.1c` Red: Extended `tests/cardMove.test.ts` (renamed `checks the column, the card, the same column, then open direct parents` + gate/cascade/dangling parent checks) -> `13 pass, 4 fail` (open-parent gate rejection, close cascade `ready`, dangling `Card not found: ghost`).
  - `1.2` Green: Added `TaskCard.parentIds?: readonly string[]`, module-private column constants (`CLOSED_COLUMNS`, `OPEN_PARENT_GATED_COLUMNS`, `PARENT_BLOCKED_COLUMN`, `PARENT_RELEASED_COLUMN`), `LinkCardParentInput`, `UnlinkCardParentInput`, `ChildProgress`, `isClosedColumn`, `formatCardRef`, `withoutParents`, `parentCardsOf`, `openParentsOf`, `childCardsOf`, `childProgressOf`, iterative explicit frame-stack `findDependencyCycle`, `linkCardParent`, `unlinkCardParent`, and extended `moveCard` in `src/domain/board.ts` + `src/domain/index.ts`. Verified `cardDependenciesDomain.test.ts` (`9 pass, 155 expect()`), `cardMove.test.ts` (`17 pass, 69 expect()`), full `bun test` green, `typecheck` exit `0`, `lint` (`57 files`) exit `0`.
- **2 Store serialization and validation** (`tests/cardDependenciesStore.test.ts`, `src/store/boardRepository.ts`):
  - `2.1` Red: Created `tests/cardDependenciesStore.test.ts` using `createHostBoardRepository(fake.host.storage)` -> `0 pass, 3 fail` (missing `parentIds` round trip, missing `Invalid task record: malformed fields` precedence, corrupted graphs accepted).
  - `2.2` Green: Added `parseParentIds`, `validateDependencyGraph(tasks)`, and `serializeTaskParentIds` in `src/store/boardRepository.ts` (`parentIds` serialized canonically after `assigneeProjectId`; slice 4/6/7 payloads kept byte-identical; duplicate `task.id`, dangling parent, and cycles rejected with `Invalid board payload in storage` on both load and save before `GUEST_STORAGE_VALUE_BYTES`). Verified `cardDependenciesStore.test.ts` (`3 pass, 39 expect()`), full `bun test` (`36 files`) green, `typecheck` exit `0`, `lint` (`58 files`) exit `0`.
- **3 Test support** (`tests/support/host.ts`, `tests/support/panel.ts`):
  - Extended `seedCard` with 6th positional parameter `parentIds?: readonly string[]`; excluded `section.card-dependencies` from `panelButton`/`panelAllButtons`; added scoped dependency test helpers (`dependencySection`, `parentDependencyItems`, `childDependencyItems`, `parentDependencyTitles`, `childDependencyTitles`, `addParentTrigger`, `addParentTriggerText`, `openAddParent`, `addParentOptionLabels`, `pickAddParent`, `removeParentButton`, `removeChildButton`, `dependencyErrorText`, `tileChildProgressText`). Ran `format`, full `bun test`, `typecheck`, `lint` — exit `0`.
- **4 Dependency commands** (`tests/cardDependenciesCommand.test.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, `tests/support/dom.ts`):
  - `4.1` Red: Created `tests/cardDependenciesCommand.test.ts` -> `0 pass, 3 fail` (`TypeError: spy.handlers().onLinkCardParent is not a function`).
  - `4.2` Green: Added `onLinkCardParent` and `onUnlinkCardParent` to `BoardHandlers` (`src/ui/surfaceRenderer.ts`), `UNUSED_HANDLERS` (`tests/support/dom.ts`), and `createBoardReady` via the single `applyAndSave` / `saveBoard(` path (`src/ui/boardReady.ts`). Verified `cardDependenciesCommand.test.ts` (`3 pass, 57 expect()`), full `bun test` green, `typecheck` exit `0`, `lint` (`59 files`) exit `0`.
- **5 Dependency styles and `surfaceRenderer` purity** (`tests/cardDependenciesStyles.test.ts`, `panel/style.css`):
  - `5.1` Red: Created `tests/cardDependenciesStyles.test.ts` -> `1 pass, 1 fail` (`surfaceRenderer` purity pass; missing CSS rules failed).
  - `5.2` Green: Added `.board-card-children`, `.card-dependencies*`, `.card-dependency-*`, and `@media (pointer: coarse)` rules (`min-height: 2.75rem`) in `panel/style.css` without `--*` definitions, `px` tokens, pre-selector comments, or modifying `#root { padding: 12px }`. Verified `cardDependenciesStyles.test.ts` (`2 pass, 66 expect()`), full `bun test` green, `typecheck` exit `0`, `lint` (`60 files`) exit `0`.
- **6 Dependency UI, tile counter, existing suites, and lifecycle**:
  - `6.0a` Red: Updated `tests/createCard.test.ts` (`27/28/28/29/29/28` + explicit linked `28` case), `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, `tests/assigneePanelCommand.test.ts`, and `tests/boardPolish.test.ts` -> observed `93 pass, 6 fail` across 5 files.
  - `6.0b` Check: Updated `tests/moveButtons.test.ts`, `tests/movePrompt.test.ts`, and `tests/moveCommand.test.ts` -> observed `68 pass, 1 fail` (`moveButtons` failed on missing `section.card-dependencies`; `movePrompt` and `moveCommand` passed against `1.2` + `4.2` gate/cascade behavior).
  - `6.1a` Red: Created `tests/cardDependenciesSource.test.ts` and `tests/cardDependenciesPanel.test.ts` -> observed `1 pass, 8 fail` (`surfaceRenderer` baseline `focus(` passed; `src/ui/cardDependencies.ts` missing ENOENT and all 7 UI tests failed).
  - `6.1b` Green: Created `src/ui/cardDependencies.ts` (`DependencyBusy`, `CardDependenciesCallbacks`, `mountCardDependencies`, isolated from `surfaceRenderer.ts`) and updated `src/ui/surfaceRenderer.ts` (`paintCard(list, state, card)`, `paintCardMeta(node, state, card)` with `.board-card-children`, `DetailState.dependencyBusy` / `dependencyError`, `holdsDrafts`, `paintDetail` pre-validation of `parentCardsOf(state, card.id)` before creating `section.card-detail` or detail controls, `submitLinkParent`, `submitUnlinkParent`, `submitUnlinkChild`, `runDependencyCommand`). Verified all 11 targeted suites (`179 pass, 0 fail, 1086 expect()`), full `bun test`, `typecheck`, and `lint` (`63 files`) exit `0`.
- **7 Full run, format, build, check** (`panel/main.js`, `panel/page.js`):
  - Ran `bun test` (`550 pass, 0 fail, 3962 expect()` across `40` files), `bun run format`, `bun run build` (rebuilt `panel/main.js` and `panel/page.js`), and `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest` `Package is ready to add in Settings → Extensions.`) — exit `0`.

---

## Manifest & Deviations

- **Manifest**: `openchamber.contributes.capabilities` in `package.json` remains unchanged (`['sessions']`).
- **Deviations from `openspec/goals/hermes-kanban-board/*` & earlier slices (decided and recorded in `design.md`)**:
  - **D3a (`moveCard` scope & `linkCardParent` demotion)**: Manual `moveCard` gates only `'done'` and `'review'` on open direct parents (narrowing `kanban-04/proposal.md` line 11, which originally anticipated gating `ready`/`running`/`review`, and narrowing a literal reading of `queue.md` line 70 so `archived`, `ready`, `todo`, `triage`, `blocked`, and `running` stay movable even with an open parent). `linkCardParent` demotes `ready -> todo` only when adding an open parent and leaves `triage`/`todo`/`running`/`blocked`/`review`/`done`/`archived` unchanged.
  - **D4 (`unlinkCardParent` transition rule)**: Removing a parent promotes a `todo` child to `ready` (`updatedAtIso: nowIso`) only when the removed parent itself was open (`!isClosedColumn`) and zero open direct parents remain; removing an already-closed parent keeps `todo` unchanged.
  - **UI polish spec sync from `7e6970b`**: Updated modified requirements in `card-move` (`Move buttons` single `mountSelect` `'Choose column'`), `card-comments` (`formatCommentTime` localized timestamp + `title` attribute), and `board-columns` (`div.board-card-meta`, `nav.board-switcher`, `@media (pointer: coarse)` touch sizes) to match live `master` code without modifying `openspec/goals/*`.
- **Test Harness Adjustments from `plan.md`**:
  - `tests/cardDependenciesStore.test.ts` accesses `loadBoard`/`saveBoard` through `createHostBoardRepository(fake.host.storage)` (matching `src/store/index.ts` exports).
  - `tests/cardDependenciesCommand.test.ts` spies on `fake.host.storage.delete` (`spyOn`) and exercises cross-surface sync at the command layer via `createBoardReady` + `rendererSpy` (before `section.card-dependencies` exists in `6.1b`), while full DOM cross-surface tests live in `tests/cardDependenciesPanel.test.ts`.
  - `tests/cardDependenciesPanel.test.ts` checks `messageOf(7) === '7'` (matching `surfaceRenderer.ts` `messageOf`) and `.oc-sdk-popup-search input.oc-sdk-input` (matching `@openchamber/sdk/ui`'s `mountSelect` DOM).
- **Risk 1 (Corrupted legacy boards with duplicate task ids)**:
  - `validateDependencyGraph` intentionally rejects duplicate `task.id` with `Invalid board payload in storage` on both `deserializeBoardState`/`loadBoard` and `serializeBoardState`/`saveBoard` rather than allowing corrupted ids or silently dropping duplicates (`no-implicit-defaults-fallbacks.mdc`).
- **Open Unapproved Recommendations (`no-unapproved-limits.mdc`)**:
  - None installed in slice 8: dependency parent/child count limits, graph depth limits, and gating `kanban-10` start-session while `openParentsOf(board, id).length > 0` are recommended for explicit user decision in slice 10 / later slices only if desired; no caps or unrequested gates were added.
- **Configs and Suppressions**:
  - Zero edits to `tsconfig.json`, `biome.json`, or `package.json`; zero suppression comments (`biome-ignore`, `@ts-ignore`, `@ts-expect-error`); zero `--no-verify`; zero unapproved limits or implicit fallbacks.

---

## Downstream Obligations

- **Goal documents**: `openspec/goals/hermes-kanban-board/*` remain unedited.
- **Slice 9 (`kanban-09-board-persistence`)**: MUST log `link` and `unlink` operations AND every cascaded child `columnId` transition (`todo <-> ready`) produced by `moveCard`, `linkCardParent`, or `unlinkCardParent` as separate events (deriving changed tasks by id-diffing pre/post `BoardState` or extending command results uniformly).
- **Slice 10 (`kanban-10-card-session-start`)**: `queue.md` entry 10 does not block starting a `ready` card that happens to have an open direct parent (reachable via manual `moveCard` under D3a). Recommendation (unapproved in slice 8): consider gating Start when `openParentsOf(board, id).length > 0` in slice 10 if desired.
- **Slices 11, 12, 14, 18**: Consume `openParentsOf`, `parentCardsOf`, `childProgressOf`, `isClosedColumn`, and `moveCard` directly from `src/domain/index.ts`; slice 18 dispatcher MUST enforce `openParentsOf(board, id).length === 0` before claiming a `ready` card (D3a).
- **Slices 13 & 22**: Consume `parentCardsOf(board, id)` in `parentIds` insertion order; slice 22 extends `CreateCardInput` with ordered `parentIds` and inherits tenant from the first non-empty parent label in that order.
- **Slice 15 (`kanban-15-multi-board`)**: Isolates `parentIds` and `validateDependencyGraph` per board document automatically.
- **Slices 17 & 25**: Implement their own atomic `applyAndSave` command composing `createCard` + `linkCardParent` calls (leaving slice-8 `createCard` 6-key with no batch dependency API).
- **Slice 19 (`kanban-19-bulk-card-actions`)**: Implement dedicated `deleteCard` stripping deleted id from surviving `parentIds` and performing a full `todo -> ready` recount in one atomic save (never calling `unlinkCardParent` post-removal, noting `queue.md` entry 19 promotes any `todo` child whose remaining parents are closed even if the deleted parent was closed, differing intentionally from D4), and order bulk status moves parent-first or report per-card open-parent rejections.

---

## Tasks

- **Completed**: `21 of 21` checkboxes (`0.1` through `7.4`)
- **Remaining**: `0`

---

## Next step

Execute Task `7.4` (tick `7.4`, verify clean scoped `git status` and zero staged dotfiles, commit `feat(kanban-08): add card dependencies, cycles, and parent-child gates`), then run Phase D merge + archive on `master`.
