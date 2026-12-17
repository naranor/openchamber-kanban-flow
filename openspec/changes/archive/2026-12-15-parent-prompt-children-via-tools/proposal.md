## Why

Parents that Decompose into many children cannot start safely if every child's `workReport` / `completionSummary` is pasted into the session-start prompt — the text hits OpenChamber's attach limit and start fails. The parent agent still must process each child's results. Index children by id and title in the start prompt, tell the agent to load details with board tools, and require processing those results.

## What Changes

**Session-start prompt for cards with direct children**
- From: prompt may include parent-run blocks and description/comments only; no child index or fetch directive.
- To: after parent-run blocks and before Description, emit a Children id+title list, boardSlug for tool calls, fetch instructions (`kanban_show`), and a MUST directive to obtain and process each child's work results; never embed child report bodies in the start prompt.
- Reason: avoid context overflow while keeping the synthesis job explicit.
- Impact: non-breaking for cards without children; parents with many children become startable.

**Show API / agent show for parents**
- From: `GET /v1/cards/:id` and `kanban_show` expose `parents` (with optional reports) but not a lightweight children index.
- To: include `children: [{ id, title, columnId }]` for direct children (no report bodies on that index); fetching a child card still returns that child's `workReport`, `completionSummary`, comments, etc. as today.
- Reason: tool discovery matches the prompt index.
- Impact: additive JSON/text; agents and tests that ignore unknown fields stay fine.

**Decompose**
- From/To: child creation unchanged. Optional: decompose system prompt notes the parent will later synthesize via tools (no new wire types).
- Impact: non-breaking.

## Capabilities

### New Capabilities
- (none)

### Modified Capabilities
- `run-history`: session-start prompt gains children index + tool fetch directive + process MUST; `buildSessionStartPrompt` takes boardSlug for the instruction.
- `agent-board-tools`: `kanban_show` prints a Children index for direct children without embedding their reports.
- `board-service`: `GET /v1/cards/:id` returns the same lightweight `children` array.

## Impact

- Domain: `buildSessionStartPrompt` / `WithPin` signature and tests (`sessionStartDomain`).
- Call sites: guest start, dispatcher, service session start — pass `boardSlug`.
- Service show route + plugin `kanban_show` formatting + related tests.
- No new capabilities, no service LLM, no auto-rollup on child Done.
