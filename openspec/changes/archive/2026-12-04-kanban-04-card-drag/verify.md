# Verify: kanban-04-card-drag

Result: `bun run check` passed (format:check, lint with `--error-on-warnings`, `tsc --noEmit`, `bun test`: 273 pass, 0 fail, build, `verify:manifest`).

## card-move

| Requirement | Evidence |
| --- | --- |
| Domain function `moveCard`, `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation` | `tests/cardMove.test.ts` (all scenarios incl. check order, no mutation, place by time and priority); `cardDrag.test.ts` `the renderer source names the drag constants and keeps the column ids out` (Source stays clean) |
| Move command | `tests/moveCommand.test.ts`: `move command` (write once, failures, oversize, load token), `command queue with a move`, `two surfaces with a move`, `only the shared persist step writes` |
| Drag and drop | `tests/cardDrag.test.ts`: draggable, named constants, drag start, drag over (valid and every refusal), drop (valid and every refusal), drag end, repaint keeps drag, load error drops drag, drop leaves the panel alone |
| Move prompt | `tests/movePrompt.test.ts`: direct and confirmed moves, failed moves, replacing and blocking, stale prompt, panes independent, busy create/edit, edit mode, no focus or scroll |
| Move buttons | `tests/moveButtons.test.ts` `move buttons` (seven buttons, nine in panel, direct and confirmed press, follow the card, none in edit mode, disabled while busy) |
| Move follows renders and loads | `tests/movePrompt.test.ts` `moves follow renders and loads` (load error for `Error` and non-`Error`, move result after a load error, create and edit results keep the prompt, second paint) |
| Move styles | `tests/moveButtons.test.ts` `move styles` (five selectors, no `--` definition, no `px`) |

## board-columns

| Requirement | Evidence |
| --- | --- |
| All columns stay on one row (allowed controls) | `tests/createCard.test.ts` `mounts only the allowed controls` (21 buttons, draggable cards, no menu or select, edit mode); `tests/surface.test.ts` `board column layout` unchanged and green; manifest has no new capability (`tests/manifest.test.ts`, `verify:manifest`) |
