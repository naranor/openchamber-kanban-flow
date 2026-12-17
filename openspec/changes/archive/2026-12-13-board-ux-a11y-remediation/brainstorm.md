## Design Summary

Remediate guest board UX and a11y gaps found by Impeccable critique (21/40) and audit (13/20): unstable `paint()` destroying dialogs/drafts/focus, unlabeled gate/review fields and unnamed dialogs, `window.confirm`/`alert` for destructive and bulk validation, chrome header/filter reorder + detail drawer covering header/bulk, small mobile switcher text, panel vs page identical chrome, and form recognition gaps (dispatcher empty = null, required unmarked). Domain, persistence, and host command contracts stay unchanged. Follow-up to archived `board-forms-ux-polish` (dialogs/sections already exist); this change hardens behavior, a11y, and remaining chrome issues.

Scope locked by user: fix all critique/audit findings and run all recommended Impeccable actions (`harden`, `clarify`, `optimize`, `layout`, `adapt`, `polish`). Tone: Operate clinical; destructive delete/archive get explicit chrome dialogs.

## Alternatives Considered

### Alternative A: Spec-only polish of copy and CSS
- **Approach**: Relabel bulk Done → Clear selection, bump switcher font-size, add placeholders/hints; leave `paint()` and `window.confirm` alone.
- **Pros**: Small diff; fast ship.
- **Cons**: Leaves P1 a11y (focus, unnamed dialogs, keyboard trap) and draft loss; audit still fails WCAG A items.
- **Why not chosen**: User ordered full remediation; A leaves blocking findings.

### Alternative B: Incremental harden of gates only
- **Approach**: Fix complete/block/review dialogs (names, labels, `aria-*`, Cancel while busy) and stop recreating gate on paint; defer bulk confirm, layout, panel slice, touch.
- **Pros**: Highest a11y ROI first; smaller than C.
- **Cons**: Critique P1 chrome/layout and bulk delete remain; recommended `/layout` `/adapt` undone.
- **Why not chosen**: User asked for all recommended actions, not a subset.

### Alternative C: Full guest remediation package
- **Approach**: One change covering paint/draft/focus integrity, dialog a11y + clarify labels, chrome dialogs replacing confirm/alert, stable header/filter layout + detail inset for header/bulk, bulk hierarchy, panel operate-slice, touch/target sizes, switcher text, token fallback polish — guest UI only.
- **Pros**: Matches critique+audit end-to-end; one sync of living specs (`surface-form-chrome`, bulk, gates, filters, multi-board, live-board).
- **Cons**: Large UI diff; many presentation tests.
- **Why not chosen**: N/A — chosen.

## Agreed Approach

**Alternative C.** Implement guest-only remediation driven by living specs deltas. Prefer SDK field mounts (`mountTextField` / `mountSelect`) for errors/`aria-invalid` where already used for create-card. Keep drafts in renderer state; do not tear down open chrome dialogs or bulk panels on unrelated `paint()`. Replace `window.confirm`/`alert` with `.board-chrome-dialog` flows. Panel (`surface: 'panel'`) gets a compressed operate chrome emphasizing Running/Blocked/Review; page keeps full column board. No new domain commands, no invented numeric defaults, no hard-coded colors beyond removing the existing `#3b82f6` accent fallback.

## Key Decisions

1. **Draft survival**: lifecycle, swarm, bulk complete/block drafts live in renderer state; open dialogs/panels are not removed by `removeBoardBody` while active.
2. **Destructive UX**: delete cards, archive cards, archive board, remove attachment use chrome dialogs with card/board names and irreversibility or restore promise; Cancel secondary, destructive primary only for delete.
3. **Bulk bar**: one primary (Change status); Clear selection (rename from Done) secondary/ghost; Delete destructive/quiet separate; Running/Review omitted or disabled in status select (refuse strings remain if somehow chosen).
4. **Dialog a11y**: every `dialog.board-chrome-dialog` gets `aria-labelledby` → `h2` id; gate titles include card title; review textarea labeled; errors `role="alert"` + field `aria-invalid`/`aria-describedby` or SDK `error` prop.
5. **Focus**: `openDetail` focuses Close or titled heading; checkbox selection outside card `role="button"`; busy gate keeps Cancel that discards/generation-stales request; swarm step change focuses first control of visible step.
6. **Chrome layout**: stable paint order — board header then filters then columns; detail open insets header + bulk + columns; repeat card click closes detail (session open stays explicit button).
7. **Panel slice**: `surface: 'panel'` shows compact status strip (Running/Blocked/Review counts + short list or jump) and reduced lifecycle chrome; full board remains on page.
8. **Touch/responsive**: coarse targets ≥24px (prefer 44px for primary); keep Move as drag alternative; switcher labels ≥11px (not SDK `xs` alone if it yields 10.5px).
9. **Clarify**: dispatcher empty = unset with visible hint; Skills “one per line”; required markers before submit; Auto-decompose one-line consequence.
10. **Out of scope**: PRODUCT.md/init, redesign visual world, domain/dispatcher algorithm changes, inventing priority whitelist.

## Open Questions

None blocking — user locked full-fix scope. Panel slice density (counts-only vs mini-list) decided in design as counts + jump to page columns without inventing a second board document.
