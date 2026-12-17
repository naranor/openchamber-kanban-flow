# Verify: kanban-05-card-comments

Result: `bun run check` exited 0 (`biome format .`, `biome lint --error-on-warnings .`, `tsc --noEmit`, `bun test`: 362 pass, 0 fail, 2348 `expect()` calls across 18 files, `bun run build`, `verify:manifest`: `Package is ready to add in Settings → Extensions.`).

## card-comments

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Domain comment and label functions | All 10 scenarios (`Add a comment`, `Second comment goes last`, `Check order of addComment`, `Comment on any column`, `Text is stored as given`, `Set user label`, `Setting an empty label rejects`, `Existing comments keep their author`, `Input board is not mutated`, `No domain limit`) | `tests/cardComments.test.ts` (`addComment`, `setUserLabel` describe blocks) |
| Comment and label commands | All 15 scenarios (`Add comment command writes once`, `Set user label command writes once`, `Command failures do not write`, `Write failure`, `Oversize comment is refused`, `Earlier load does not overwrite a comment`, `Comment and label commands share the queue`, `Rejection does not stop the queue`, `One save site and no storage in renderers`, `Both surfaces share storage`, `Only the board key`, `Setting the same label still writes`, `Commenting on a card deleted elsewhere fails without writing`, `Comment uses the label currently in storage`, `Overlapping cross-surface commands follow last write`) | `tests/commentCommand.test.ts` (all 18 tests) |
| Comment feed and composer UI | All 15 scenarios (`Comment section position and empty feed`, `Comment feed renders plain text and ISO timestamps`, `No label shows name form without Cancel`, `Name save busy and failure`, `Send comment succeeds and handles errors`, `Blank comment draft shows domain error`, `Stale board errors show in comment error`, `Oversize comment shows error in UI`, `Result for a gone panel still repaints`, `Reopened panel is not busy`, `Stale caption writes stored label and refreshes`, `Change name and Cancel`, `Edit during busy send or name save`, `Independent from create form and move prompt`, `Comment source stays clean`, `Comment UI makes no focus or scroll call`, `Both surfaces paint comments`) | `tests/commentPanel.test.ts` (`comment feed layout and plain text rendering`, `name form, composer, and errors`, `cross-pane behavior, drafts, and reset rules`, `both surfaces, comment source safety, no focus/scroll, and styles`) |
| Comment drafts and paint-time reset | All 7 scenarios (`Card press with drafts`, `Whitespace draft holds the panel`, `Hidden comment draft when label is unset`, `Name draft that is no longer painted`, `Drafts survive edit mode`, `Load removes the card with drafts`, `Load error drops drafts and resolve repaints`) | `tests/commentPanel.test.ts` (`card press holds panel...`, `hidden comment draft...`, `paint-time reset...`, `commentDraft, nameDraft, and nameEditing survive Edit then Cancel`, `load removing card or load error drops drafts...`) |
| Comment styles | `Comment styles` (all 14 selectors, required flex/wrap/gap/pre-wrap/overflow-wrap declarations, no `--` property definitions or `px` in those rule blocks, `#root` padding untouched) | `tests/commentPanel.test.ts` (14 style tests + root padding test) |

## board-columns

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Empty board document | `Empty document` (`userLabel` absent on `createEmptyBoard()`), `Drag helper is gone` | `tests/cardComments.test.ts` (`createEmptyBoard omits userLabel`), `tests/domain.test.ts` (`does not declare moveTaskToColumn`) |
| Board storage load | All 15 scenarios (`Missing value`, `Empty task array`, `Null or non-object payload`, `Unknown column id`, `Bad task field`, `Non-object task`, `Stored columns are ignored`, `Serialize omits columns`, `Key is the board key`, `Oversize save is refused`, `Save at the limit`, `Multi-byte size`, `Large payload still loads`, `Slice 4 payload stays compatible`, `Comments and label round trip`, `Malformed comments`, `Malformed user label and check order`) | `tests/commentStore.test.ts` (all 19 tests), `tests/domain.test.ts` (`store/boardRepository serialization` & `saveBoard size guard`), `tests/commentCommand.test.ts` (`one saveBoard site...`, `uses only the board storage key...`) |
| All columns stay on one row | `Narrow width`, `No controls`, `Only the allowed controls` (22 buttons unset / 23 buttons labeled / edit mode without `card-comments`), `Style rules stay`, no manifest capabilities | `tests/surface.test.ts`, `tests/commentPanel.test.ts` (`empty board paints only the eight plus buttons...`), `tests/createCard.test.ts` (`mounts only the allowed controls`), `tests/manifest.test.ts`, `bun run verify:manifest` |

## card-creation

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Domain function `createCard` | Existing scenarios + `Board user label is preserved` (preserved when set, absent when omitted) | `tests/domain.test.ts`, `tests/cardComments.test.ts` (`createCard keeps userLabel when set and omits it when absent`) |

## card-editing

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Domain function `updateCard` | Existing scenarios + `Existing comments and unknown keys survive` + `Board user label is preserved` | `tests/cardEditing.test.ts`, `tests/cardComments.test.ts` (`updateCard keeps comments same reference, unknown keys, and userLabel...`) |
| Detail panel | All existing scenarios (with updated `Cancel returns the old text and writes nothing` allowing `section.card-comments` input) + view `section.card-comments` order + `holdsDrafts` + `Edit` keeping comment/name drafts, errors, and busy flags + `Close` dropping all state | `tests/cardDetail.test.ts`, `tests/commentPanel.test.ts` |
| Panel follows loads | All existing scenarios + `renderBoard` preserving `commentBusy`, `commentError`, `nameEditing`, `nameError`, `nameDraft` except the four reset rules | `tests/cardDetail.test.ts`, `tests/commentPanel.test.ts` (`renderBoard preserves commentBusy...`, `paint-time reset...`) |

## card-move

| Requirement | Scenario / Scope | Evidence |
| --- | --- | --- |
| Domain function `moveCard` | Existing scenarios + preserving `comments` reference + `Board user label is preserved` + `Source stays clean` | `tests/cardMove.test.ts`, `tests/cardComments.test.ts` (`moveCard keeps comments same reference and userLabel...`), `tests/cardDrag.test.ts`, `tests/commentPanel.test.ts` (`surfaceRenderer.ts contains no match for case-sensitive /blocked\|done\|archived/`) |
| Move buttons | All existing scenarios (`div.card-detail-move` before `section.card-comments`; `panelAllButtons` / `panelButton` scoped outside `section.card-comments`) | `tests/moveButtons.test.ts`, `tests/createCard.test.ts` (`mounts only the allowed controls`) |
| Move follows renders and loads | All existing scenarios + `Comment and label results keep the prompt` | `tests/movePrompt.test.ts`, `tests/commentPanel.test.ts` (`busy Send does not block... and keeps form + prompt on resolve`) |
