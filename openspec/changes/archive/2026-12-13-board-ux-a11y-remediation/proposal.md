## Why

Impeccable critique (21/40) and audit (13/20) show the board still loses drafts on `paint()`, leaves gate/review dialogs unnamed or unlabeled, routes delete/archive through `window.confirm`, and lets the detail drawer cover header/bulk while panel and page share the same heavy chrome. After `board-forms-ux-polish` landed dialog shells, these remaining guest defects still block WCAG A paths and Operate scanability. Fixing them now closes the remediation before more agent chrome lands on the same surfaces.

## What Changes

**Paint / draft / focus integrity**
- From: `removeBoardBody` tears down open chrome dialogs and bulk panels; drafts only in DOM; `openDetail` leaves focus on the card; busy gate blocks Escape/Cancel.
- To: Open dialogs/panels survive unrelated paints; drafts in renderer state; focus moves into detail; Cancel stays available while busy (stale generation).
- Reason: Stop silent data loss and keyboard traps.
- Impact: Non-breaking guest UX; presentation tests update.

**Dialog and form a11y + clarify**
- From: Review textarea unlabeled; dialogs without `aria-labelledby`; errors as bare text; required unmarked; dispatcher empty meaning only in error strings.
- To: Named dialogs, labeled/required fields, alert + field association (SDK `error` where possible), human hints for empty=unset and Skills one-per-line; gate titles include card name.
- Reason: WCAG labels/errors and recognition over recall.
- Impact: Non-breaking; surface-form-chrome and gate specs update.

**Destructive and bulk chrome**
- From: `window.confirm`/`alert`; bulk Done means clear selection; equal primary weight including Delete; Running/Review offered then refused.
- To: Chrome confirm dialogs with names + irreversibility/restore copy; Clear selection secondary; one primary Change status; Delete destructive; Running/Review not choosable (or disabled) with living refuse strings retained as safety.
- Reason: Error prevention and hierarchy.
- Impact: Non-breaking; bulk/multi-board presentation.

**Chrome layout + panel slice + adapt/polish**
- From: Header/filters order flips; detail overlays header/bulk; panel==page chrome; switcher 10.5px; `#3b82f6` fallback; nested checkbox in `role=button`.
- To: Stable header→filters→columns; inset header+bulk with detail; panel compressed operate strip; switcher ≥11px; no hex accent fallback; checkbox outside card button; touch targets tightened.
- Reason: Layout critique + responsive/theming audit.
- Impact: Non-breaking CSS/UI; live-board surface rules.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `surface-form-chrome`: Dialog naming, draft survival, focus into detail, confirm dialogs replacing window.confirm/alert, checkbox outside card button, busy Cancel, required/error patterns.
- `bulk-card-actions`: Clear selection label, primary/destructive hierarchy, no Running/Review as choosable targets (or disabled), chrome confirm for archive/delete, bulk drafts survive paint, inline validation instead of alert.
- `board-filters`: Stable mount order with header; filter error alert placement; dispatcher mount update without remount-on-keystroke.
- `board-dispatcher`: Empty=unset hints; human error labels; settings Cancel semantics documented.
- `multi-board`: Create/rename reject shows in-dialog error; archive/restore confirm chrome; lifecycle drafts survive paint.
- `swarm-template`: Draft survival across paint; step focus after Next/Back; required/hints as needed.
- `card-editing`: Detail focus, repeat-click closes, section a11y name; agent field hints.
- `session-start`: Repeat activation of an open card MUST NOT open the session; Open session remains the explicit control.
- `card-move`: Gate dialog a11y and card title in headings (behavior of intercepts unchanged).
- `run-history`: Complete prompt labels/required/alert/focus/busy Cancel.
- `block-unblock`: Block prompt labels/required/alert/focus/busy Cancel.
- `review-handoff`: Review textarea labeled; same dialog a11y rules.
- `live-board`: Header inset with detail; panel operate-slice chrome; switcher font floor; accent fallback removed; touch target CSS.
- `board-columns`: Empty column accessible node (not only `::before`) if required by living inventory.
- `card-creation`: No requirement change beyond shared chrome language already present (confirm if tests need empty-column a11y only).
- `card-attachments`: Remove-attachment confirm via chrome dialog.
- `card-comments`: Name/comment errors as alert/associated; markdown link target semantics if in polish scope.
- `card-markdown`: Drop misleading `target="_blank"` when host handles navigation.

## Impact

Guest UI: `src/ui/surfaceRenderer.ts`, `boardFilters.ts`, `boardDispatcherSettings.ts`, `swarmTemplateForm.ts`, `bulkCardRunner.ts`, `bulkCardActions.ts`, `markdownView.ts`, `panel/style.css`, panel/page presentation tests, rebuilt IIFE bundles. Domain, board-service wire, persistence, and host APIs unchanged. No new capabilities; living specs get deltas only.
