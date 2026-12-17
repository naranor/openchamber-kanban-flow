# Apply: kanban-04-card-drag

Branch `kanban-04-card-drag`. Each group: tests first and red, then code until green.

- **1 Domain** (`tests/cardMove.test.ts`, `src/domain/board.ts`, `src/domain/index.ts`): `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, `moveCard` (checks: unknown column, card not found, same column; same index, other tasks are the same objects).
- **2 Test support** (`tests/support/dom.ts`, `tests/support/panel.ts`): `onMoveCard` in `UNUSED_HANDLERS`; helpers `dragStub`, `dragEvent`, `columnNode`, `movePrompt`, `panelAllButtons`, `moveButtons`, `listenerErrors`, `mountBoard`; `panelButtons` narrowed to `div.card-detail-actions`.
- **3 Move command** (`tests/moveCommand.test.ts`, `src/ui/boardReady.ts`, `BoardHandlers`): `onMoveCard` through the shared `applyAndSave`; still one `saveBoard(` call.
- **4 Drag and drop** (`tests/cardDrag.test.ts`, `src/ui/surfaceRenderer.ts`): `DRAG_DATA_TYPE`, `DRAG_EFFECT`, `draggable="true"`, `dragstart`/`dragend` on cards, `dragover`/`drop` on column sections, move state (`canMove`, `requestMove`, `submitMove`, `cancelMove`).
- **5 Move prompt** (`tests/movePrompt.test.ts`, `src/ui/surfaceRenderer.ts`): stale-state drop in `paint()`, `clear()` drops move and drag, `section.card-move` in the target column (`paintMove`).
- **6 Buttons and styles** (`tests/moveButtons.test.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`): `div.card-detail-move` with `Move to <Column>` buttons in view mode; CSS rules for the prompt and the buttons.
- **7 Earlier tests, run, commit**: `tests/createCard.test.ts` `mounts only the allowed controls` rewritten (21 buttons, draggable cards, no menu or select). `bun test`, `bun run format`, `bun run build`, `bun run check` all green; `panel/main.js` and `panel/page.js` rebuilt.

## Deviations

- None from `plan.md`: the plan code was applied as written and needed no bug fixes.
- `mountBoard(fake, deps)` takes the dependencies as a required argument (as in `plan.md`), so no implicit default clock or id source exists in the test support.
- No change to linter or TypeScript config; no suppression comments.
