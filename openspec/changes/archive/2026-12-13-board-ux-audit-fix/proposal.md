## Why

Dual-agent UI/UX audit found unreadable primary/destructive buttons (wrong `--oc-*` token pairs vs SDK), session ticks remounting the open card drawer and wiping caret/scroll, and Operate surfaces that dump more than four equal decisions at once (header, filters, detail, gates, bulk). Prior polish landed dialogs and many a11y baselines; remaining contrast, density, and control-language defects still block scanability. Closing them now finishes guest remediation before more agent chrome lands on the same surfaces.

## What Changes

**Button and token contrast**
- From: Solid `--oc-primary`/`--oc-error` overrides with `--oc-primary-text`/`--oc-error-text`; uncovered SDK defaults and bare native buttons; ghost with no resting affordance; invalid `--oc-danger` / `--oc-muted-fg`; drop-target empty uses `--oc-primary-text`.
- To: Token pairs matching SDK semantics (tint+text or solid+fg); SDK-classed chrome controls; discoverable ghost; valid error/muted tokens; drop-target uses `--oc-primary`.
- Reason: Invisible CTAs and theme breakage.
- Impact: Non-breaking guest CSS/UI.

**Session status without full paint**
- From: Session projections call full `paint()` and remount detail.
- To: Patch card meta + open session strip only; preserve drafts/focus/scroll.
- Reason: Silent draft/caret loss while a card runs.
- Impact: Non-breaking; live-board / session-start presentation.

**Density and hierarchy**
- From: Always-open Agent settings; Schedule/deps/attachments/events always expanded; Edit+Unblock both primary; complete optional fields always shown; page header shows all lifecycle buttons; filters always fully open; empty column ignores filters; bulk status applies on select change; swarm Next without step validation.
- To: Collapsed disclosures; one primary per row; optional complete fields collapsed; Board actions menu on page; filter disclosure + Clear filters; filter-aware empty copy; bulk apply via button; swarm step N/3 + validate before Next.
- Reason: Cognitive overload and mis-affordance.
- Impact: Non-breaking guest UX; presentation tests update.

**a11y, Escape, copy**
- From: Uneven alerts; Delete autofocus; Escape traps in Edit/comment; unlabeled file input; jargon dumps; leftover `window.confirm`; switcher 11px floor already present but other micro-copy issues remain.
- To: Unified alert/error association; Cancel-first destructive focus; Escape cancels Edit / blurs comment; labeled file input; human labels/helpers; chrome confirm only; honest Select-cards pressed copy; child progress wording.
- Reason: WCAG and recognition over recall.
- Impact: Non-breaking.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `surface-form-chrome`: Button token pairing, ghost resting affordance, unified control language, Escape/Edit rules, destructive confirm focus, error alert pattern.
- `live-board`: Session projection MUST NOT remount detail; board loading before first paint; drop-target empty color; switcher/selection token polish as needed.
- `session-start`: Open detail session strip updates without destroying sibling draft controls.
- `card-editing`: Collapsed agent/schedule sections; Edit primary vs Unblock secondary; Escape cancels Edit; priority helper copy.
- `board-filters`: Search always visible; other filters disclosed; Clear filters; settings entry unchanged in dialog.
- `board-columns`: Filter-aware empty-column copy and clear affordance.
- `board-dispatcher`: Grouped fields, units in helpers, valid muted token for notes.
- `multi-board`: Page lifecycle actions in Board actions menu; SDK-styled lifecycle controls.
- `swarm-template`: Step indicator, validate before Next, role one-liner, SDK toggle.
- `bulk-card-actions`: Explicit apply for status change; complete optional density; bulk panel naming/focus.
- `run-history`: Optional complete fields under disclosure; Confirm verb copy; runs human time.
- `block-unblock`: Human block-type labels; alert consistency.
- `review-handoff`: Alert/copy consistency with shared chrome.
- `card-attachments`: Labeled file input; remove via chrome confirm; error token fix.
- `card-comments`: Escape blur-first; markdown link tokens; name/error alerts.
- `card-markdown`: Themed link color/contrast.
- `card-move`: Move/Cancel hierarchy readable under new button rules.
- `card-assignee` / `triage-orchestration` / `card-dependencies` / `hotspot-comments`: Secondary/ghost variants and alerts as touched by shared chrome (deltas only where behavior/copy changes).

## Impact

Guest UI: `panel/style.css`, `src/ui/surfaceRenderer.ts`, `boardFilters.ts`, `boardDispatcherSettings.ts`, `swarmTemplateForm.ts`, `bulkCardRunner.ts`, `chromeConfirm.ts`, `markdownView.ts`, related UI helpers, presentation tests, rebuilt `panel/*.js`. Domain, board-service, persistence, and host APIs unchanged.
