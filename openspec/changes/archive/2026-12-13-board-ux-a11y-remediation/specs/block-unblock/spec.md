## ADDED Requirements

### Requirement: Block reason is labeled and required

The block prompt reason textarea MUST have a visible label whose text includes `Reason` and `required`. The type select and `blockType` wire value MUST stay as in the living block prompt. Errors MUST use `role="alert"` on `.card-block-prompt-error` and MUST mark the reason field invalid and described by that error. Unblock MUST stay an immediate detail action.

#### Scenario: Reason label is visible

- **WHEN** the block prompt opens
- **THEN** the reason textarea has a visible label that includes `Reason` and `required`

#### Scenario: Blank reason alerts inside the dialog

- **WHEN** the user confirms with a blank reason
- **THEN** the prompt stays open, `.card-block-prompt-error` has `role="alert"`, and no `blockCard` apply runs

---

### Requirement: Block Cancel stays available while busy

Cancel MUST stay enabled while block apply is in flight. Cancel MUST dismiss the prompt without apply and MUST ignore that in-flight result. The dialog MUST follow `surface-form-chrome` for accessible name and card title in the heading.

#### Scenario: Cancel during block apply

- **WHEN** block Confirm is in flight and the user activates Cancel
- **THEN** the prompt closes and that in-flight request does not block the card
