## Design Summary

Remediate every guest UI/UX finding from the dual-agent audit (Usability + Visual/a11y) of the Kanban board and forms: unreadable primary/destructive buttons from token misuse, SDK default buttons left outside chrome overrides, overloaded chrome and card-detail, filter/empty-state lies, form density without progressive disclosure, three control languages (SDK / bare / native), ghost discoverability, invalid CSS tokens, a11y gaps (alerts, focus, Escape, destructive autofocus, unlabeled file input), session-tick full detail rebuild, and jargon/copy issues. Domain, persistence, host APIs, and numeric dispatcher contracts stay unchanged. Follow-up to archived `board-ux-a11y-remediation` and `board-forms-ux-polish` — those landed dialog shells and many a11y fixes; this change closes the remaining contrast, density, hierarchy, and polish defects listed in the audit.

Scope locked by user via `/opsx:ff`: fix all findings from that consolidated audit report. Tone: Operate clinical; colors only from host `--oc-*` tokens; no invented defaults or silent fallbacks.

## Alternatives Considered

### Alternative A: CSS-only button token patch
- **Approach**: Fix `panel/style.css` button overrides to use `--oc-primary-fg` / correct destructive pairing; leave form density, chrome IA, Escape, and session paint alone.
- **Pros**: Tiny diff; closes the most visible “invisible button” symptom fast.
- **Cons**: Leaves Critical #2 (session tick rebuild), Critical #3 (detail overload), and all High/Medium density and a11y items.
- **Why not chosen**: User ordered full audit remediation, not the single CSS fix.

### Alternative B: Contrast + detail collapse only
- **Approach**: Fix button tokens globally, stop full detail `paint()` on session projections, collapse Agent settings / Schedule / Dependencies / Attachments / Events behind `<details>`, leave header/filter IA and jargon for later.
- **Pros**: Highest ROI Critical trio; smaller than C.
- **Cons**: Filters still overloaded; empty-column filter lie; Escape/Edit traps; bare buttons; swarm step validation; bulk complete wall remain.
- **Why not chosen**: User said “всех выше указанных замечаний”.

### Alternative C: Full guest audit remediation package
- **Approach**: One change covering (1) button/token contrast system-wide, (2) session-status partial update without tearing detail, (3) progressive disclosure and hierarchy in detail/edit/gates/settings, (4) chrome IA (header menu, filter disclosure + clear-all, panel slice already-present operate strip tightened), (5) unify controls on SDK classes, (6) a11y/error/focus/Escape/confirm polish, (7) copy/human labels and empty-filter honesty — guest UI + presentation tests + rebuilt IIFE only.
- **Pros**: Matches locked audit end-to-end; one sync of living specs.
- **Cons**: Large UI diff; many presentation tests.
- **Why not chosen**: N/A — chosen.

## Agreed Approach

**Alternative C.** Guest-only remediation driven by living-spec deltas. Prefer SDK mounts and `--oc-*` token pairs that match SDK semantics (`primary-text` on tint, `primary-fg` on solid fill — or drop solid overrides and keep SDK tint). Do not invent priority whitelists or dispatcher defaults. Prefer collapsing always-on sections over deleting capabilities.

## Key Decisions

1. **Button contrast**: Remove solid `--oc-primary`+`--oc-primary-text` / `--oc-error`+`--oc-error-text` overrides that fight SDK semantics; if a surface needs solid primary, use `--oc-primary-fg` on `--oc-primary`. Ensure default actions outside former override containers remain readable (tint+`primary-text` or explicit variant). Ghost keeps quiet treatment but gains a visible resting affordance (border or subtle raised) without looking primary.
2. **Session paint**: Live session updates MUST patch card meta + open `section.card-session` only; MUST NOT call full `paint()` that remounts detail while drafts exist.
3. **Detail density**: Agent settings closed by default in view and edit; Schedule / Dependencies / Attachments / Events (and read-only Runs+Block as Activity where natural) behind disclosure; Edit one primary; Unblock secondary/outline.
4. **Chrome IA**: Page lifecycle actions beyond picker collapse into Board actions menu (panel already has this); filters: Search always visible, remaining filters in a disclosure with Clear filters; empty column with active filters says cards are hidden by filter and offers clear — not “create”.
5. **Gates / bulk / swarm**: Complete optional handoff fields under disclosure; bulk status apply on explicit button not bare `change`; swarm validates required fields before Next; show step N of 3.
6. **Control language**: Lifecycle/select/swarm toggle/settings open use `oc-sdk-btn` (or `mountButton`); prefer SDK fields where already patterned; native schedule/file get labels + `color-scheme` alignment.
7. **a11y polish**: Unified error class with `role="alert"`; destructive confirm initial focus on Cancel; Escape cancels Edit; comment field Escape blurs before trapping; file input labeled; bulk panel named; board loading state before first paint; live region for status changes where specs already expect status visibility; drop-target empty uses `--oc-primary` not `--oc-primary-text`; fix `--oc-danger` → `--oc-error-text`, `--oc-muted-fg` → `--oc-muted`.
8. **Copy**: Human labels for block types, events, swarm roles one-liner, dispatcher field helpers with units; Select cards pressed text honest; child progress “N/M children”; no `window.confirm` leftovers.
9. **Out of scope**: Domain/dispatcher algorithms, inventing numeric caps, PRODUCT.md visual-world redesign, undo stack for moves.

## Open Questions

None blocking — user locked “fix all audit findings”. Panel operate-strip retained; page keeps full board. Filter disclosure label: `Filters` with Clear filters control.
