## ADDED Requirements

### Requirement: Complete prompt marks required and optional fields

The complete prompt MUST keep the fields Summary, Changed files, How verified, and Remaining risk. The Summary label MUST include `Summary` and `required`. Each handoff label MUST include its field name (`Changed files`, `How verified`, or `Remaining risk`) and `optional`. Blank handoff omission and `onCompleteCard` apply MUST stay as in the living complete prompt.

#### Scenario: Summary is required and handoff is optional

- **WHEN** the complete prompt opens
- **THEN** the summary label includes `Summary` and `required`, and each handoff label includes its field name and `optional`

#### Scenario: Blank handoff stays omitted

- **WHEN** the user confirms with a summary only and the three handoff fields empty
- **THEN** the apply wire includes `summary` only and does not include `handoff`

---

### Requirement: Complete prompt alerts and keeps Cancel

The complete prompt MUST follow `surface-form-chrome` for dialog name, card title in the heading, `role="alert"` on `.card-complete-prompt-error`, invalid summary association, and Cancel while busy.

#### Scenario: Error alerts and Cancel stays available

- **WHEN** Confirm is in flight after a non-blank summary
- **THEN** Cancel stays enabled and an apply error is shown with `role="alert"` on `.card-complete-prompt-error`
