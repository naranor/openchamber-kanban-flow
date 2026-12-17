## ADDED Requirements

### Requirement: Review prompt mounts in chrome dialog

Request review and Request changes prompts (`div.card-review-prompt` with textarea, Confirm, Cancel, error) MUST mount inside `dialog.board-chrome-dialog` per `surface-form-chrome` and MUST NOT mount inside `section.card-detail`. `section.card-review` trigger buttons remain in detail Work grouping. Closing detail MUST still cancel the prompt. No prompt path may call `focus()` or `scrollIntoView`.

#### Scenario: Request review opens dialog

- **WHEN** a running card presses Request review
- **THEN** `div.card-review-prompt` appears inside an open chrome dialog with primary Confirm
