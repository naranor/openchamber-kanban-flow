## ADDED Requirements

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
