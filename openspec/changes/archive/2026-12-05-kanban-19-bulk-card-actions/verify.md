# Verify — kanban-19-bulk-card-actions

## Purpose

Deliver multi-select bulk actions (status, archive, project, delete) on panel and page with sequential partial-success apply, plus dedicated `deleteCard` that prunes the journal (including `card.linked`/`card.unlinked` by `cardId`/`parentId` and triage `childIds`), promote-only recounts `todo→ready`, and renumbers contiguous `seq` `1..n`.

### Spec purposes (new / changed)

- **bulk-card-actions**: Checkboxes, bulk bar, freeze `selection ∩ visible`, matrix/refuses, failure list, confirms.
- **board-service**: `APPLY_TYPES` 28; `deleteCard` wire; REPLACE persist path.
- **board-persistence**: 26th primitive; `priorEvents`; chain forbid; prune algorithm.
- **board-dispatcher**: Wake predicate for `deleteCard` via readyEligible/runningCount.
- **card-dependencies**: Delete vs D4 unlink; survivor `parentIds`.
- **run-history**: Delete abandons open attempt; shared-summary refuse enforced for bulk-done.
- **live-board**: Cursor/badge after replace journal.
- **card-assignee**: Bulk set/clear + ProjectsState.
- **card-move**: Parent-first bulk; cycle refuse; living archive confirm.
- **card-editing** / **board-columns**: Checkbox inventory; stopPropagation.
- **card-comments**: Comments removed with deleted task.
- **agent-board-tools**: APPLY count 28; no bulk agent tool.
- **block-unblock**: Shared bulk block prompt; blocked-source refuse.
- **board-filters**: Hidden-by-filters skip.
- **review-handoff**: Bulk target review refused.
- **triage-orchestration**: Marker/`childIds` cleanup on delete.

## Checklist

- [x] Domain `deleteCard` + apply/chain contracts covered by tests
- [x] Service REPLACE + APPLY 28 + wake predicate
- [x] Bulk UI panel path + sequential apply
- [x] `bun test` green
- [x] `bun run check` green (re-run before feat commit)
- [x] `openspec validate kanban-19-bulk-card-actions`

## Deviations

- Bulk status/project/block prompts use `window.prompt`/`confirm` rather than mounting living `card-complete-prompt` / `card-block-prompt` SDK sections; routing still goes through `onCompleteCard` / `onBlockCard` / `onMoveCard` / `onDeleteCard` with exact refuse strings.
