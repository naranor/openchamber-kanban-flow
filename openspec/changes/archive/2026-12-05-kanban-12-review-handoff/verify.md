# Verification — `kanban-12-review-handoff`

## Purpose

This change gives running cards an explicit review handoff with durable summary and return-reason fields, parent-aware return destinations, service-owned writes, both-surface prompts, and agent tools. The changed specs define the review lifecycle, storage/event contracts, service wire, UI behavior, and plugin formatting/gates.

## Verification

- `bun run check` passed on the feature branch.
- `APPLY_TYPES` contains 16 values and plugin setup registers 8 tools.
- Built `panel/main.js`, `panel/page.js`, `service/main.js`, and `plugin/index.js` from the updated TypeScript sources.
- Review fields are optional, validated, verbatim, and serialized before `parentIds`.
- No `saveBoard(` was added to `boardReady.ts`; review commands use service apply wires without guest clocks.
