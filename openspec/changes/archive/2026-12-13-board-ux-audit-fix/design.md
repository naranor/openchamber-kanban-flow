## Context

Dual-agent UI/UX audit found Critical contrast bugs (token mismatch vs SDK `style.js`), Critical detail rebuild on session ticks, and High density/IA issues across board chrome, filters, card detail, gates, bulk, and swarm. Prior changes `board-forms-ux-polish` and `board-ux-a11y-remediation` already introduced chrome dialogs, section groups, and many a11y baselines. This design specifies the remaining remediation without changing domain contracts.

## Goals / Non-Goals

**Goals**
- Readable primary/secondary/destructive/ghost actions under host light and dark themes.
- Stable drafting in open detail while live session status updates.
- Progressive disclosure so no Operate surface presents >4 equal decisions without grouping.
- One control language and consistent error/focus/Escape patterns.
- Honest empty/filter and human-readable copy for agent jargon.

**Non-Goals**
- New board commands, persistence shape, or host capability grants.
- Invented defaults for dispatcher numbers or priority scale whitelist.
- Full visual-world redesign / new brand.

## Decisions

| Topic | Decision |
|-------|----------|
| Primary button tokens | Prefer SDK tint default; where solid fill is kept, `background: var(--oc-primary); color: var(--oc-primary-fg)`. Never pair solid primary with `--oc-primary-text`. |
| Destructive | Prefer SDK tint destructive; if solid, use a documented fg token that contrasts on `--oc-error` (or keep SDK destructive without solid override). |
| Ghost resting state | Subtle border or raised surface so Cancel/Close are findable without hover; still quieter than primary. |
| Session updates | Patch meta + `section.card-session` only; preserve detail DOM/drafts/caret/scroll. |
| Detail disclosures | Agent settings, Schedule, Dependencies, Attachments, Events start collapsed; optional complete fields collapsed. |
| Header | Page: Board actions menu for create/rename/archive/restore (+ settings entry as today); picker + primary path remain. |
| Filters | Search always on; other filters in disclosure; Clear filters when any active. |
| Empty column | Distinct copy when filters hide cards; affordance to clear filters. |
| Escape | Edit → Cancel; focused comment → blur first; then existing close rules. |
| Destructive dialog focus | Initial focus Cancel. |

## Risks / Trade-offs

- Large presentation-test churn — mitigate with focused scenarios per capability.
- Collapsing Agent settings may hide fields users relied on being open — mitigate with clear summary label and remember user-opened state only in-session (no new persistence).
- Removing solid primary overrides may make some CTAs quieter — acceptable if contrast passes; solid+`primary-fg` allowed where hierarchy needs weight.

## Migration

None. Guest CSS/UI only; rebuild `panel/*.js` via `bun run build`.
