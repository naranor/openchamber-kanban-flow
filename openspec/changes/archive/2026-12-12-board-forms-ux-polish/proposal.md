## Why

Design critique of the live board showed chrome and forms pulling attention away from columns: Board settings expand into the document flow, the card detail drawer is a flat scroll of sections, Complete/Block/Review nest inside that drawer, and chrome dialogs/bulk/swarm use a different control language than SDK fields. Fixing these now keeps the board usable as agent workflows add more form surface without teaching a second UI dialect.

## What Changes

**Board chrome focus**
- From: Board settings + dispatcher fields expand inline above columns; Restore reads as a strong right-side CTA.
- To: Settings open in a chrome dialog from a chrome control; filters stay one compact toolbar; Restore sits with other board lifecycle actions.
- Reason: Columns must be the first visual job.
- Impact: Non-breaking guest UI; living filter/dispatcher presentation specs update.

**Card detail hierarchy**
- From: Flat mount order of move, assignee, schedule, triage, deps, attachments, comments, events with prompts inline.
- To: Grouped Primary / Work / Relations / Discussion sections; secondary blocks in disclosures where appropriate.
- Reason: Clear reading order and shorter primary path.
- Impact: Non-breaking; card-editing and related surface specs update.

**Gate prompts as modals**
- From: Complete, Block, and Review prompts mount inside `section.card-detail`.
- To: Those prompts mount in `dialog.board-chrome-dialog` overlays with primary Confirm and secondary Cancel.
- Reason: Avoid four textareas mid-drawer while other sections remain visible.
- Impact: Non-breaking guest UX; run-history, block-unblock, review-handoff, card-editing deltas.

**Unified form language + Swarm steps**
- From: Mixed native buttons/inputs vs SDK mounts; Swarm is one field wall.
- To: Chrome dialogs, bulk panels, and Swarm use the same primary/secondary button language as SDK; Swarm presents Root → Workers → Verifier/Assembler steps with unchanged fields and apply.
- Reason: One control dialect; reduce swarm cognitive load.
- Impact: Non-breaking; multi-board, swarm-template, bulk-card-actions presentation updates.

**Copy polish**
- From: Developer-ish view strings (e.g. `Goal: true`) and unit-heavy labels without hierarchy.
- To: Human-readable view copy and clearer unit hints on dispatcher fields; priority remains integer text per domain.
- Reason: Accessibility and scanability.
- Impact: Non-breaking copy/CSS/tests.

## Capabilities

### New Capabilities
- `surface-form-chrome`: Shared guest rules for chrome dialogs, primary/secondary actions, compact filter toolbar, board-settings dialog placement, and detail section grouping so all surfaces share one form language.

### Modified Capabilities
- `board-filters`: Board settings / auto-decompose leave the inline expand path for a settings dialog entry; filter toolbar compaction.
- `board-dispatcher`: Dispatcher settings UI mounts inside the board-settings chrome dialog, not an always-in-flow panel under filters.
- `board-columns`: Empty/detail mount inventories no longer require Auto-decompose / dispatcher Save inside `details.board-settings` in the document flow; prompt nodes may live under chrome dialogs.
- `triage-orchestration`: Auto-decompose control moves from inline `details.board-settings` into the board-settings dialog.
- `card-editing`: Detail view section groups; Complete/Block/Review no longer required inside the drawer body.
- `card-move`: Complete/Block interception still applies; prompts open as chrome dialogs rather than only inside detail.
- `run-history`: Complete prompt mounts as a chrome dialog overlay.
- `block-unblock`: Block prompt mounts as a chrome dialog overlay.
- `review-handoff`: Review prompt mounts as a chrome dialog overlay.
- `swarm-template`: Stepped form presentation inside the existing swarm dialog; same fields and apply semantics.
- `multi-board`: Create/Rename/Restore dialog actions use primary/secondary language; Restore grouped with board lifecycle actions.
- `bulk-card-actions`: Bulk bar and panels use the shared primary/secondary control language and adequate touch targets.
- `live-board`: Chrome CSS/class expectations for settings dialog and prompt overlays on both surfaces.
- `card-creation`: Inline create card Create = primary, Cancel = secondary (presentation only).

## Impact

Guest UI only: `src/ui/surfaceRenderer.ts`, `boardFilters.ts`, `boardDispatcherSettings.ts`, `swarmTemplateForm.ts`, `bulkCardRunner.ts`, related CSS in `panel/style.css`, panel/page presentation tests. Domain, service apply wire, and storage contracts unchanged. Built IIFE bundles updated via `bun run build`.
