## ADDED Requirements

### Requirement: Gate dialogs follow shared chrome accessibility

Done, Blocked, and running-to-Review interceptions MUST keep opening the complete, block, and review prompts and MUST NOT open `section.card-move` for those targets. Those prompts MUST follow `surface-form-chrome` for dialog name, card title in the heading, alert errors, invalid fields, and Cancel while busy. Archived confirmation MUST stay on the living move-confirm path. Domain intercept rules MUST stay unchanged.

#### Scenario: Done still opens the complete dialog

- **WHEN** Move to Done is chosen
- **THEN** the complete prompt dialog opens, `section.card-move` is not used, and the dialog heading includes the card title

#### Scenario: Archived still uses move confirmation

- **WHEN** Move to Archived is chosen
- **THEN** the living archived move confirmation appears before apply

#### Scenario: Running to review still opens review

- **WHEN** a running card is moved to Review
- **THEN** the review prompt dialog opens and no raw `moveCard` is sent before confirm
