# surface-form-chrome Specification

## Purpose

Shared guest rules for chrome dialogs, primary/secondary actions, compact filter toolbar, board-settings dialog placement, and detail section grouping so all surfaces share one form language.

## Requirements

### Requirement: Shared primary and secondary actions

Every guest chrome dialog, bulk panel, swarm dialog, inline create form, and card-detail primary action row MUST distinguish a primary action (Create, Save, Confirm, Apply swarm template, Save dispatcher settings) from a secondary action (Cancel, Close, Done that only exits select mode). Primary actions MUST use the same visual language as `@openchamber/sdk/ui` primary/`mountButton` accents (`oc-sdk-btn` compatible). Secondary actions MUST use a quieter ghost/secondary treatment. Native `<button>` controls in those surfaces MUST carry classes that share that language. Colors MUST come only from host `--oc-*` tokens.

#### Scenario: Create board Save is primary

- **WHEN** the Create board dialog is open
- **THEN** Save is visually primary and Cancel is secondary

#### Scenario: Complete Confirm is primary

- **WHEN** the complete prompt dialog is open
- **THEN** Confirm is visually primary and Cancel is secondary

### Requirement: Board settings chrome dialog

Both surfaces MUST expose a chrome control that opens `dialog.board-chrome-dialog.board-settings-dialog` (for example `button.board-settings-open` labeled `Board settings`). Auto-decompose and `section.board-dispatcher-settings` MUST mount inside that dialog, not inside an always-in-document-flow `details.board-settings` under `section.board-filters`. With the dialog closed, columns MUST sit immediately under the filter toolbar without a tall settings strip. Closing Cancel or the dialog backdrop MUST discard unsaved dispatcher drafts only when the living dispatcher draft rules already discard them; otherwise drafts follow living busy/error rules.

#### Scenario: Settings closed keeps columns high

- **WHEN** the board paints with the settings dialog closed
- **THEN** no `details.board-settings` expands above `.board-columns` and Auto-decompose is not visible until the settings dialog opens

#### Scenario: Settings dialog hosts dispatcher fields

- **WHEN** the user opens Board settings
- **THEN** Auto-decompose and the dispatcher fields including Save dispatcher settings appear inside `dialog.board-settings-dialog`

### Requirement: Compact filter toolbar

`div.board-filters-controls` MUST remain a compact toolbar (wrapping allowed) hosting always-visible Search plus a Filters disclosure that contains project filter, tenant filter, Show archived, and Select cards. It MUST NOT host Auto-decompose or dispatcher fields. CSS MUST keep the toolbar visually secondary to `.board-columns`.

#### Scenario: Toolbar omits dispatcher

- **WHEN** `section.board-filters` is inspected with settings closed
- **THEN** `.board-filters-controls` does not contain Save dispatcher settings

#### Scenario: Toolbar uses Filters disclosure

- **WHEN** `section.board-filters` is inspected with no active non-search filters
- **THEN** project, tenant, archived, and select-mode controls are not all forced visible outside a Filters disclosure

### Requirement: Card detail section groups

In view mode, `section.card-detail` MUST group children into containers with classes `card-detail-primary`, `card-detail-work`, `card-detail-relations`, and `card-detail-discussion` in that order. Primary MUST include title, priority, description, error, Edit/Unblock/Close actions, and Move to. Work MUST include assignee, session, schedule, and triage when applicable. Relations MUST include parents/children dependencies. Discussion MUST include attachments, comments (including name), and events. Agent settings, review summary strip, runs, and block memory sections MAY sit in Work or a disclosure but MUST NOT precede Primary actions. Existing child section class names (`card-assignee`, `card-dependencies`, …) MUST remain on their nodes for tests.

#### Scenario: Primary precedes discussion

- **WHEN** a view-mode detail panel is open
- **THEN** `.card-detail-primary` appears before `.card-detail-discussion` and Comments live under discussion

### Requirement: Gate prompts as chrome dialogs

When `completePrompt`, `blockPrompt`, or `reviewPrompt` is open, the corresponding `div.card-complete-prompt`, `div.card-block-prompt`, or `div.card-review-prompt` MUST mount inside a modal `dialog.board-chrome-dialog` (with a stable modifier class such as `card-gate-dialog`) appended under `#root`, and MUST NOT mount as a descendant of `section.card-detail`. Confirm and Cancel semantics, drafts, errors, busy flags, Escape ordering, and apply handlers MUST remain as in living run-history, block-unblock, and review-handoff requirements. Closing the dialog via Cancel MUST clear that prompt state without apply.

#### Scenario: Complete prompt is a dialog

- **WHEN** the user targets Done from Move to
- **THEN** `div.card-complete-prompt` exists inside an open `dialog.board-chrome-dialog` and not inside `section.card-detail`

#### Scenario: Block prompt is a dialog

- **WHEN** the user targets Blocked from Move to
- **THEN** `div.card-block-prompt` exists inside an open `dialog.board-chrome-dialog` and not inside `section.card-detail`

#### Scenario: Review prompt is a dialog

- **WHEN** the user presses Request review on a running card
- **THEN** `div.card-review-prompt` exists inside an open `dialog.board-chrome-dialog` and not inside `section.card-detail`

### Requirement: Human-readable agent view copy

View-mode agent/goal lines MUST use human-readable copy. When `goal` is true the UI MUST show a clear phrase such as `Goal card` (not `Goal: true`). Dispatcher claim-hold and attachment-size labels MUST keep units in the label or an adjacent hint without inventing default numeric values. Priority remains an integer text field per living `parsePriority` (no invented whitelist).

#### Scenario: Goal true is not boolean dump

- **WHEN** a card with `goal: true` is open in view mode and agent fields are shown
- **THEN** the UI does not display the exact string `Goal: true`

### Requirement: Chrome dialogs name themselves with a heading

Every open `dialog.board-chrome-dialog` MUST expose an accessible name by setting `aria-labelledby` to the id of an `h2` inside that dialog. That `h2` MUST be visible. The dialog MUST NOT rely on an unlabeled `dialog` element.

#### Scenario: Settings dialog is named by its heading

- **WHEN** the Board settings dialog is open
- **THEN** the dialog `aria-labelledby` matches the id of its visible `h2`

#### Scenario: Gate dialog is named by its heading

- **WHEN** a complete, block, or review gate dialog is open
- **THEN** that dialog `aria-labelledby` matches the id of its visible `h2`

---

### Requirement: Gate heading includes the card title

The visible `h2` of a complete, block, or review gate dialog MUST include the stored title of the card the prompt applies to. Domain gate commands MUST stay unchanged.

#### Scenario: Complete heading names the card

- **WHEN** the complete prompt opens for a card titled `Ship notes`
- **THEN** the dialog `h2` text includes `Ship notes`

#### Scenario: Review heading names the card

- **WHEN** the request-review prompt opens for a card titled `Ship notes`
- **THEN** the dialog `h2` text includes `Ship notes`

---

### Requirement: Open chrome drafts survive unrelated paint

While a chrome dialog or bulk panel is open and its subject card or board still exists, an unrelated `paint()` MUST keep that overlay and MUST restore its drafts from renderer state. `removeBoardBody` MUST NOT discard those drafts. `clear()` and `renderError()` MUST still drop overlays under the living load-error rules. When the subject card or board is gone, the overlay MUST close.

#### Scenario: Gate draft remains after another card paint

- **WHEN** a complete prompt draft is non-empty and an unrelated successful paint runs while that card still exists
- **THEN** the complete dialog stays open and the summary draft text is unchanged

#### Scenario: Cleared surface drops the dialog

- **WHEN** `clear()` or `renderError()` runs while a chrome dialog is open
- **THEN** that dialog is gone

---

### Requirement: Confirm helper replaces window confirm and alert

Bulk delete, bulk archive, board archive, and attachment remove MUST confirm through one guest chrome dialog helper (`dialog.board-chrome-dialog`) and MUST NOT call `window.confirm`. Bulk validation messages MUST NOT call `window.alert`. The helper MUST show a title, a body, a secondary Cancel, and a primary action. Cancel MUST NOT apply the action. Colors MUST come only from host `--oc-*` tokens.

#### Scenario: Delete confirm is a chrome dialog

- **WHEN** the user starts bulk delete
- **THEN** a chrome confirm dialog is shown and `window.confirm` is not called

#### Scenario: Cancel does not delete

- **WHEN** the user cancels the delete confirm
- **THEN** no `deleteCard` apply runs

---

### Requirement: Delete and archive confirms differ

Delete confirms MUST use a destructive primary and MUST state that deletion cannot be undone. Archive confirms MUST state that the board or cards can be restored and MUST NOT use the delete destructive primary.

#### Scenario: Archive confirm promises restore

- **WHEN** the user starts a board archive confirm
- **THEN** the dialog states that the board can be restored and its primary action is not the delete destructive treatment

---

### Requirement: Opening detail moves focus into the panel

`openDetail` MUST move focus to the detail Close control or to the detail heading (`tabindex="-1"`). Focus MUST NOT remain on the card that was activated. Closing detail MUST return focus to that card when it is still mounted. This focus move MUST NOT call `scrollIntoView`.

#### Scenario: Focus enters detail

- **WHEN** the user opens card detail from a card
- **THEN** focus is on Close or on the detail heading and not on the card

#### Scenario: Close returns to the card

- **WHEN** the user activates Close and the card is still mounted
- **THEN** focus is on that card

---

### Requirement: Selection checkbox is outside the card button

The selection checkbox MUST NOT be a descendant of the card node that has `role="button"`. The card button and the checkbox MUST be separate controls. Checkbox activation MUST still avoid opening detail. Card keyboard activation MUST still ignore events whose target is the checkbox.

#### Scenario: Checkbox is not inside the button

- **WHEN** a card is painted with selection enabled
- **THEN** the checkbox is not inside the element with `role="button"`

#### Scenario: Checkbox still does not open detail

- **WHEN** the user activates that checkbox
- **THEN** selection toggles and detail does not open

---

### Requirement: Busy gate keeps Cancel

While a complete, block, or review apply is in flight, Cancel MUST stay enabled. Cancel MUST dismiss the prompt without apply and MUST ignore a later result of that in-flight request. Confirm MUST stay unavailable while that request is in flight. Escape on that dialog while busy MUST dismiss the same way as Cancel so the dialog is not a keyboard trap. The review prompt path MUST still avoid `focus()` and `scrollIntoView`.

#### Scenario: Cancel during complete

- **WHEN** complete Confirm is in flight and the user activates Cancel
- **THEN** the prompt closes, the card column is unchanged by that request, and a later resolve of that request does not apply

#### Scenario: Escape during block

- **WHEN** block Confirm is in flight and Escape is dispatched on the block dialog
- **THEN** the prompt closes without `blockCard` from that request

---

### Requirement: Form errors use alert and field invalid state

Guest form and gate errors MUST be exposed with `role="alert"`. The invalid field MUST set `aria-invalid="true"` and MUST reference the error with `aria-describedby`, or MUST use the SDK field `error` prop that provides that association. The error text MUST remain visible.

#### Scenario: Complete error is an alert

- **WHEN** complete Confirm fails validation or apply
- **THEN** the error node has `role="alert"` and the summary field is marked invalid and described by that error

### Requirement: Primary and destructive button token pairing

Guest styles MUST NOT paint a solid `var(--oc-primary)` fill with `color: var(--oc-primary-text)`, and MUST NOT paint a solid `var(--oc-error)` fill with `color: var(--oc-error-text)`. Where a solid primary fill is used, the text color MUST be `var(--oc-primary-fg)`. Otherwise primary actions MUST keep the `@openchamber/sdk/ui` default tint treatment (`--oc-primary-text` on the SDK primary tint). Destructive actions MUST keep the SDK destructive tint treatment unless a solid fill is paired with a foreground token that contrasts on `--oc-error`. Colors MUST come only from host `--oc-*` tokens.

#### Scenario: Solid primary uses primary-fg

- **WHEN** `panel/style.css` declares a solid `--oc-primary` background on an `oc-sdk-btn` default variant
- **THEN** that rule sets `color` to `var(--oc-primary-fg)` and not `var(--oc-primary-text)`

#### Scenario: No solid error plus error-text pair

- **WHEN** `panel/style.css` is read for destructive button overrides
- **THEN** it does not pair a solid `--oc-error` background with `color: var(--oc-error-text)`

---

### Requirement: Ghost actions stay discoverable at rest

Ghost/secondary Cancel, Close, and Clear actions that use `data-variant='ghost'` MUST remain quieter than primary actions and MUST still show a resting affordance (visible border or raised surface using `--oc-*` tokens) so they are recognizable without hover. They MUST NOT rely on hover alone for discoverability.

#### Scenario: Ghost Cancel is visible without hover

- **WHEN** a chrome dialog shows Cancel as ghost
- **THEN** Cancel is visually distinct from plain body text while the pointer is not hovering

---

### Requirement: Chrome controls share the SDK button language

Lifecycle and board-chrome triggers that are `<button>` elements (Board actions open, Create board, Rename board, Archive board, Restore boards open, Board settings open, Select cards, Swarm template toggle) MUST use `oc-sdk oc-sdk-btn` classes (or `mountButton`) so they share the same visual language as other guest actions. The stylesheet MUST NOT leave those triggers as unstyled native buttons beside SDK buttons.

#### Scenario: Board actions open uses SDK button classes

- **WHEN** the Board actions control is painted
- **THEN** it carries `oc-sdk-btn` (or is created via `mountButton`)

#### Scenario: Select cards uses SDK button classes

- **WHEN** Select cards is painted
- **THEN** it carries `oc-sdk-btn` (or is created via `mountButton`)

---

### Requirement: Escape cancels card edit mode

While card detail is in Edit mode, pressing Escape MUST cancel edit (same outcome as Cancel) and MUST restore view mode without applying. Escape MUST NOT be swallowed solely because Edit is open.

#### Scenario: Escape leaves edit without save

- **WHEN** detail is in Edit mode with a dirty title draft and the user presses Escape
- **THEN** view mode returns and the unsaved title is not applied

---

### Requirement: Destructive confirm focuses Cancel first

When a destructive chrome confirm dialog opens (bulk delete or any confirm whose primary is destructive), initial focus MUST land on Cancel, not on the destructive primary. Cancel MUST remain available.

#### Scenario: Delete confirm focuses Cancel

- **WHEN** the bulk delete confirm dialog opens
- **THEN** focus is on Cancel

---

### Requirement: Guest error text uses error tokens and alerts

Guest error nodes for schedule, assignee, session, triage, dependencies, hotspot actions, attachments, detail, move, and lifecycle MUST use `var(--oc-error-text)` (not `--oc-danger` or muted fallbacks) and MUST expose `role="alert"` when they show a message. Where a field is invalid, the control MUST be associated (`aria-invalid` / `aria-describedby` or SDK `error`) per living gate patterns.

#### Scenario: Attachment error uses error-text

- **WHEN** an attachment error is shown
- **THEN** its color uses `var(--oc-error-text)` and the node has `role="alert"`

#### Scenario: Stylesheet drops oc-danger

- **WHEN** `panel/style.css` is read
- **THEN** it does not reference `--oc-danger`

---
