## ADDED Requirements

### Requirement: Waiting QA and release children finish by complete

`SESSION_START_PROTOCOL` inside `buildSessionStartPrompt` MUST include this sentence verbatim: `When a direct child is not done or archived and its title starts with "QA:" or "Release:", call kanban_complete. Do not kanban_block for review-required and do not kanban_request_review while such a child is waiting.` The protocol MUST still name `kanban_complete`, `kanban_request_review`, and `kanban_block`. No card field is added for the child role.

#### Scenario: Start prompt names waiting QA and release children

- **WHEN** `buildSessionStartPrompt` runs for a ready card
- **THEN** the prompt contains `QA:` and `Release:` and tells the agent to call `kanban_complete` and not to `kanban_request_review` while such a child is waiting
