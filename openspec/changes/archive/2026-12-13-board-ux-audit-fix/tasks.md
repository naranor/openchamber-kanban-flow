## 1. Button tokens and shared chrome CSS

- [x] 1.1 Fix `panel/style.css` primary/destructive overrides: no solid+`primary-text`/`error-text`; use `--oc-primary-fg` or drop solid overrides to SDK tint
- [x] 1.2 Add resting affordance for ghost buttons; fix drop-target empty to `--oc-primary`; replace `--oc-danger` and `--oc-muted-fg`; theme markdown links
- [x] 1.3 Add `color-scheme` / elevated input alignment for native schedule/file/select where needed

## 2. Control language unification

- [x] 2.1 Convert Board actions / lifecycle / settings open / Select cards / swarm toggle to `oc-sdk-btn` or `mountButton`
- [x] 2.2 Set secondary/ghost variants for Unassign, dependency Remove, Unblock; keep Edit as sole primary in that row
- [x] 2.3 Focus Cancel first in destructive `chromeConfirm`; remove remaining `window.confirm` (hotspot)

## 3. Session paint integrity

- [x] 3.1 Stop full `paint()` from session projection updates; patch card meta + open `section.card-session` only
- [x] 3.2 Add presentation test: comment draft/caret survives session tick

## 4. Detail and edit density

- [x] 4.1 Stop forcing Agent settings `open = true`; collapse Schedule, Dependencies, Attachments, Events by default
- [x] 4.2 Add priority helper copy; Escape cancels Edit; comment Escape blurs first
- [x] 4.3 Child progress text includes `children`; humanize runs times/handoff; block type `Needs input`

## 5. Filters, empty columns, header

- [x] 5.1 Wrap non-search filters in Filters disclosure; add Clear filters
- [x] 5.2 Filter-aware empty-column copy + clear affordance
- [x] 5.3 Page lifecycle behind Board actions menu (picker stays visible)

## 6. Gates, bulk, swarm, dispatcher

- [x] 6.1 Complete optional fields disclosure; action-named Confirm labels (complete/block/review)
- [x] 6.2 Bulk status apply via explicit button; name bulk panel + focus; honest Select cards pressed copy
- [x] 6.3 Swarm step N/3, validate before Next, role note, SDK toggle
- [x] 6.4 Group dispatcher fields + unit helpers; muted note token

## 7. a11y errors, loading, attachments, comments

- [x] 7.1 Unify error nodes with `role="alert"` + `--oc-error-text` / field association
- [x] 7.2 Label file input; board loading state before first paint
- [x] 7.3 Markdown link CSS tokens

## 8. Verify and ship artifacts

- [x] 8.1 Update/add presentation tests covering new scenarios
- [x] 8.2 Run `bun test` and `bun run check`; rebuild `panel/*.js` via `bun run build`
