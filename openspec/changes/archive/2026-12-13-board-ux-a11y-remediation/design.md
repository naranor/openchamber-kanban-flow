## Context

OpenChamber Kanban guest UI already mounts chrome dialogs for gates, settings, swarm, and lifecycle (`board-forms-ux-polish`). Critique/audit still find: full DOM rebuild on every `paint()`, drafts only in nodes, weak dialog/field a11y, native confirm/alert, unstable header/filter order, detail covering chrome, identical panel/page chrome, and small switcher text. Constraints: no hard-coded product defaults, no unapproved limits, guest-only (domain/service unchanged), SDK UI patterns preferred, Russian user communication / English code comments.

## Goals / Non-Goals

**Goals:**
- Survive paint without losing open dialog drafts or bulk panel text.
- WCAG A for dialogs/fields: name, labels, required, error identification/status, no keyboard trap while busy.
- Replace window.confirm/alert with chrome dialogs for destructive and bulk validation paths called out in critique.
- Stable chrome layout; detail insets header+bulk; panel operate-slice; switcher ≥11px; remove `#3b82f6` fallback; checkbox outside card button.
- Clarify dispatcher/skills/required copy without inventing numeric defaults.

**Non-Goals:**
- PRODUCT.md / visual-world redesign / new brand.
- Domain command or dispatcher algorithm changes.
- Priority whitelist or new column model.
- Inventing timeouts/retry caps.
- Full AAA contrast measurement against every host theme variant.

## Decisions

1. **Stateful chrome overlays** — Keep open gate/lifecycle/swarm/settings/bulk overlay state on `SurfaceRenderer`; `removeBoardBody` skips nodes tagged as active overlays (or re-parents without destroy). Prefer one `showModal()` per open cycle; update contents in place on validation errors.
2. **SDK fields first** — Route gate/swarm/dispatcher/lifecycle text fields through `mountTextField`/`mountSelect` when practical so `aria-invalid` and in-label errors come for free; otherwise mirror that contract manually.
3. **Confirm dialog helper** — One small guest helper for confirm/destructive prompts (title, body, primary/secondary, optional list of names) used by bulk delete/archive, board archive, attachment remove; no `window.confirm`.
4. **Bulk status select** — Omit `running` and `review` options from the chooser (living refuse strings remain as defense if invoked programmatically). Clear selection label replaces Done.
5. **Panel slice** — When `surface === 'panel'`, hide full lifecycle strip behind a compact menu or omit Create/Rename/Archive from the always-visible row; show Running/Blocked/Review counts with switcher/jump; page keeps full board. Same document/board state.
6. **Focus rules** — `openDetail` focuses Close or `h2` title (`tabindex=-1`); closing returns to card; second click on same card closes detail; Open session stays a button.
7. **Empty column** — Render a real empty-state element (visually matching current copy) instead of CSS `::before` alone so AT can see it.
8. **Theming** — `var(--oc-accent)` without hex fallback; if unset, inherit `--oc-primary` only if living host contract already guarantees one of them — otherwise leave unset (no invented color). Prefer `--oc-primary` reference already used elsewhere in file if accent optional.

## Risks / Trade-offs

- **[Risk] Skipping overlay nodes in `removeBoardBody` desyncs with board data** → Mitigation: overlays read latest board from renderer fields on each action; close overlay if subject card/board disappears.
- **[Risk] Panel slice hides board admin actions** → Mitigation: keep entry to Board settings / lifecycle behind one labeled control; page remains full admin.
- **[Risk] Large presentation test churn** → Mitigation: extend existing surface/guest tests; keep selectors (`card-complete-prompt`, etc.).
- **[Trade-off] Omitting Running/Review from bulk select vs disabled options** → Choose omit for less noise; document refuse strings as residual safety.

## Migration Plan

Ship as normal extension build (`bun run build` updates committed IIFE). No data migration. Rollback = revert guest UI commit.

## Open Questions

None for implementation kickoff.
