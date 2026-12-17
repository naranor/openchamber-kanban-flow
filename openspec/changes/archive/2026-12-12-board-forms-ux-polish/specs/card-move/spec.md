## ADDED Requirements

### Requirement: Move interception opens gate dialogs

Drag and Move-to interception for Done, Blocked, and running→Review MUST continue to open complete, block, and review prompts respectively, and MUST NOT open `section.card-move` for those targets. Those prompts MUST appear in chrome dialogs per `surface-form-chrome`. Archived confirmation MAY remain `section.card-move` or an equivalent focused confirm with primary Move and secondary Cancel.

#### Scenario: Done still bypasses move confirm

- **WHEN** Move to Done is chosen on a card
- **THEN** `section.card-move` is not used for that target and the complete prompt dialog opens
