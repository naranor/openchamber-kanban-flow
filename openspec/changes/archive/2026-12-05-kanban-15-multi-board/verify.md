# Verification — kanban-15-multi-board

## Purpose

Multi-board catalog in root `board-document.json`: switcher/create/rename/archive/restore, immutable slugs, permanent `default`, per-client selection, and required `boardSlug` on card apply/plugin tools.

## Changed specifications (Purpose texts for archive)

- `multi-board`: Board catalog identity (slug/name/description/archived), lifecycle commands/events, per-client selection preference, and header UI on panel and page.
- `board-service`: Catalog SoT at data-dir root `board-document.json`, legacy upgrade-on-read, `GET /v1/boards`, boardSlug-scoped document/cards/apply, APPLY_TYPES 22, lifecycle wires.
- `board-persistence`: Catalog parse/serialize and board.* event kinds; guest keys remain migrate courier only.
- `agent-board-tools`: Required `boardSlug` on all ten plugin tools with no fallback to `default`.

## Checks

- `bun test`: 591/591 passed.
- `bun run format`: passed.
- `bun run typecheck`: passed.
- `bun run lint`: passed.
- `bun run build`: passed; `panel/*.js`, `service/main.js`, `plugin/index.js` rebuilt.
- `bun run check`: passed.
- `openspec validate kanban-15-multi-board`: valid (warnings only for long requirement text).
