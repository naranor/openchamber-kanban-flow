# Verify — kanban-27-hotspot-comments

## Purpose

Hotspot comments (`hotspot:` prefix, case-sensitive) mark file paths on cards; when the same path appears on ≥2 hotspot comments on a board, eligible cards show «завести карточку на файл». `ensureHotspotFileCard` creates or idempotently returns one triage card with title and description equal to the verbatim path. `APPLY_TYPES` length is 36. Lineage fields on comment append are preserved.

## Checklist

- [x] Domain parse/count/match helpers exported; no new `CardComment` fields
- [x] `ensureHotspotFileCard` composite; idempotent title+description match no write/emit
- [x] UI markers `hotspot-comment`, action `hotspot-file-action`, CSS hooks
- [x] `boardReady` zero `saveBoard(`; guest `onEnsureHotspotFileCard`
- [x] Tests: `hotspotCommentsDomain`, `hotspotCommentsService`, `hotspotCommentsGuest`
- [x] Living APPLY_TYPES assertions 36
- [x] `bun run check` green on feature branch

## Notes

Implementation on branch `kanban-27-hotspot-comments`, no worktree (SFF).