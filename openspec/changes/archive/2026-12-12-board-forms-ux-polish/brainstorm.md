## Design Summary

Polish the Kanban board chrome and every guest form so the **columns stay the visual and task focus**, forms share one OpenChamber SDK control language, and dense flows (detail, Complete / Block / Review, Swarm, Board settings) use progressive disclosure or modal overlays instead of flat infinite lists. Domain commands, storage, and wire contracts stay unchanged; this change is guest UI structure, copy, CSS, and presentation tests only.

Source: design-critique of the live harness board and all forms (create/rename/restore board, swarm, filters + dispatcher settings, inline create card, detail view/edit, move confirm, complete / review / block prompts, bulk bar/panels, assignee, schedule, dependencies, comments/name, attachments).

## Alternatives Considered

### Alternative A: CSS-only polish
- **Approach**: Tweak spacing, button variants, and typography in `panel/style.css` without moving sections or changing mount order.
- **Pros**: Small diff; low test churn; quick ship.
- **Cons**: Does not fix Board settings stealing vertical space; does not regroup detail; does not unify native vs SDK controls; Complete remains nested in the drawer scroll.
- **Why not chosen**: Critique’s critical findings are structural, not cosmetic.

### Alternative B: Structural UX rebuild (chosen)
- **Approach**: Relocate Board settings into a chrome dialog; compact filters; regroup card detail into named section groups with disclosures; mount Complete / Block / Review in modal `dialog.board-chrome-dialog` overlays; route chrome dialogs, bulk panels, and swarm through SDK-styled actions (primary vs secondary); step Swarm (and optionally Complete) instead of one field wall; humanize labels; keep domain contracts.
- **Pros**: Addresses every critical/moderate critique item; preserves domain/API; matches existing `dialog.board-chrome-dialog` pattern for Create board.
- **Cons**: Larger UI/test surface; must carefully update living specs that currently require prompts inside the detail drawer.
- **Why chosen**: Matches the user’s request to fix all critique findings without inventing new product behavior.

### Alternative C: Chrome-first slice only
- **Approach**: Ship only Board settings relocation + filter compaction; leave detail/prompts/swarm for a later change.
- **Pros**: Smaller first PR.
- **Cons**: Leaves the densest pain (detail + Complete) untouched; splits one coherent UX contract across changes.
- **Why not chosen**: User asked to fix all listed remarks in one change.

## Agreed Approach

**Alternative B.** Guest-only UX restructure:

1. **Board focus** — Dispatcher / Board settings leave the main document flow; open from a chrome control into `dialog.board-chrome-dialog` (collapsed by default). Filters stay one compact toolbar row.
2. **Detail hierarchy** — View mode groups: Primary (title, priority, description, Edit/Close/Unblock, Move), Work (assignee, session, schedule, triage), Relations (parents/children), Discussion (attachments, comments, name, events). Secondary blocks use `<details>` where already used for agent settings.
3. **Gate prompts** — Complete, Block, and Review prompts render as modal chrome dialogs over the board (not inline mid-drawer). Move confirm stays a focused confirm strip or dialog with clear primary Move.
4. **One control language** — Create/Rename/Restore, Swarm, bulk panels use the same button/field visual language as SDK mounts; Save/Confirm/Apply = primary; Cancel/Done-exit = secondary/ghost.
5. **Swarm steps** — Same fields and submit semantics as today; UI presents Root → Workers → Verifier/Assembler steps inside the existing modal (no new wire fields).
6. **Copy** — Human labels (e.g. claim hold time shows a clear unit hint; avoid developer-only `Goal: true` phrasing in view). Priority remains an integer text field per domain (`parsePriority`); improve hint/validation presentation only — no invented whitelist.
7. **Restore** — Keep capability; place under board actions grouping so it does not read as the strongest CTA.

Out of scope: domain command shapes, service apply wire, column model, new limits/timeouts, inventing default dispatcher values.

## Key Decisions

- Living specs that currently require Complete/Block/Review **inside** `section.card-detail` will be **delta-updated** to require modal chrome dialogs instead.
- Swarm remains one modal and one apply; only the form presentation becomes stepped.
- Board settings dialog owns auto-decompose + dispatcher fields currently under `details.board-settings`.
- Bulk bar keeps the same actions; restyle to SDK primary/secondary and ensure touch targets.
- No new hard-coded colors; continue `--oc-*` tokens.
- Priority stays free integer text (domain); critique “select/chips” deferred unless a later spec defines an allowed set.

## Open Questions

- None blocking. Optional later: numeric `inputmode` for priority; visual companion for step indicators — not required to implement this change.
