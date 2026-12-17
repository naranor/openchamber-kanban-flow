## Design Summary

Decompose on triage already creates atomic child cards and links them to the parent. The gap is parent **execution** context: when the parent session starts, dumping every child's `workReport` / `completionSummary` into the start prompt overflows `GUEST_ATTACH_TEXT_MAX` and fails the card start.

Agreed product behavior: the parent's session-start prompt lists each **direct child by `id` and `title` only**, plus a **hard directive** to fetch each child's work results (and comments / other card fields) **via board tools** (`kanban_show` / `GET /v1/cards/:id`), then process those results as the parent's job. Full child payloads stay out of the start prompt.

Decompose remains the path that creates the children; this change does not replace decompose, and does not auto-write a summary onto the parent when children close.

## Alternatives Considered

### Alternative A: Embed full child reports in session-start prompt
- **Approach**: Mirror parent-run blocks: for each closed child, paste `workReport` / `completionSummary` / last completed run into `buildSessionStartPrompt`.
- **Pros**: Agent sees everything immediately; no tool round-trips.
- **Cons**: Many children → prompt exceeds OpenChamber attach text limit → start rejected; silent truncate forbidden by living specs.
- **Why not chosen**: User explicitly rejected context bloat; overflow is a hard failure.

### Alternative B: Index + tools + directive (chosen)
- **Approach**: Session-start lists children as id+title; fixed instruction names how to load results with tools; directive requires processing those results. Show API already returns per-card `workReport`, comments, etc. when the agent fetches one child.
- **Pros**: Bounded prompt size; scales with child count; reuses existing `kanban_show`; agent can refresh mid-session.
- **Cons**: Relies on the agent actually calling tools; weak models may skip fetches.
- **Why chosen**: Matches the owner's constraint and existing tool surface.

### Alternative C: Auto-rollup into parent description when all children Done
- **Approach**: On last child close, host/service writes a concatenated summary into the parent description or a new field.
- **Pros**: Parent card itself holds the synthesis without session tools.
- **Cons**: Still can bloat storage/prompt when parent later starts; invents a new lifecycle write; owner said the parent should **obtain and process** results while running, not receive a pre-baked dump.
- **Why not chosen**: Wrong job model (pre-summary vs agent work).

## Agreed Approach

Alternative B. Extend `buildSessionStartPrompt` (and keep `WithPin` wrapping) so that when the started card has direct children (`childCardsOf`), after the existing header / parent-run sections and before `Description:`, emit:

1. A `Children:` line listing `"title" (id)` refs (stable board order from `childCardsOf`).
2. An instruction section that names the tool path: use `kanban_show` with this board's slug and each child `cardId` to read that child's `workReport`, `completionSummary`, comments, run attempts, and other show fields as needed.
3. A direct MUST directive: the parent agent's job is to obtain those child results via tools and process them; do not treat the child list alone as sufficient work product.

Do **not** embed child `workReport` / `completionSummary` / handoff bodies in the start prompt. Do **not** change decompose child-creation mechanics except where prompts/docs must say the parent is a synthesis/processing card whose inputs are child tool fetches.

Optionally ensure `kanban_show` / show JSON make child results easy to find when showing a **child** (already largely true) and, if useful for discovery, that showing the **parent** lists direct children as id/title/columnId without embedding full reports (parity with the prompt index).

## Key Decisions

- Index-only in start prompt; payloads via tools.
- Direct children only (not transitive grandchildren) in the index.
- Include children regardless of column in the index (placement usually requires children closed before parent Ready, but the list stays complete).
- Board slug for tool calls must be available to the agent (living start/dispatcher already operates in a board context; pin or prompt must make `boardSlug` usable for `kanban_show` — lock in design/specs from current start wiring).
- No new host.generate on parent start; no service-side LLM.
- No invented limits, defaults, or silent truncation.

## Open Questions

- Exact English copy of the instruction/directive block (lock in specs).
- Whether parent `kanban_show` gains a structured `children: [{ id, title, columnId }]` array (recommended for tool discovery) or prompt-only is enough for v1.
