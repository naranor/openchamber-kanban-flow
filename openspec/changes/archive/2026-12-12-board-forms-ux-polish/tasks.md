## 1. Shared chrome action language

- [x] 1.1 Add CSS for primary/secondary chrome actions (`oc-sdk-btn` compatible) on dialogs, bulk, swarm, and create form in `panel/style.css`
- [x] 1.2 Apply primary/secondary classes to Create/Rename/Restore dialog buttons in `surfaceRenderer.ts`
- [x] 1.3 Apply primary/secondary classes to inline create form Create/Cancel
- [x] 1.4 Apply primary/secondary classes to bulk bar and bulk panel buttons in `bulkCardRunner.ts`

## 2. Board settings dialog

- [x] 2.1 Replace in-flow `details.board-settings` with a Board settings opener control in `boardFilters.ts`
- [x] 2.2 Mount Auto-decompose + dispatcher settings inside `dialog.board-chrome-dialog.board-settings-dialog`
- [x] 2.3 Keep filter toolbar as Search / project / tenant / archived / select-mode only; sync settings after `board-changed`
- [x] 2.4 Update board-filters / triage / dispatcher presentation tests for the dialog placement

## 3. Card detail section groups

- [x] 3.1 Wrap view-mode detail mounts into `card-detail-primary|work|relations|discussion` in `surfaceRenderer.ts`
- [x] 3.2 Humanize goal/agent view copy (no `Goal: true`); keep priority integer text
- [x] 3.3 Style section groups in `panel/style.css`; update detail panel tests for group hooks

## 4. Gate prompt dialogs

- [x] 4.1 Mount complete prompt in `dialog.board-chrome-dialog` instead of inside `section.card-detail`
- [x] 4.2 Mount block prompt in chrome dialog; keep Unblock on detail
- [x] 4.3 Mount review prompt in chrome dialog; keep Request review / Request changes triggers on detail
- [x] 4.4 Preserve Escape / holdsDrafts / cancel semantics; update move/complete/block/review panel tests for dialog parents

## 5. Swarm stepped form and header lifecycle

- [x] 5.1 Implement Root → Workers → Verifier/Assembler steps in `swarmTemplateForm.ts` with same fields and apply
- [x] 5.2 Style Apply primary / Cancel secondary; keep error + draft retention
- [x] 5.3 Group Restore with Create/Rename lifecycle controls in board header
- [x] 5.4 Update swarm and multi-board presentation tests

## 6. Build and quality gate

- [x] 6.1 Rebuild panel IIFE bundles (`bun run build`)
- [x] 6.2 Run `bun run check` and fix regressions without silencing linters
