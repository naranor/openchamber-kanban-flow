## ADDED Requirements

### Requirement: Create form primary and secondary actions

Inline `div.board-card-form` MUST style Create as primary and Cancel as secondary per `surface-form-chrome`. Field, busy, error, and `formId` semantics MUST remain as in the living Create form requirement.

#### Scenario: Create is primary

- **WHEN** the create form is open in a column
- **THEN** Create is visually primary and Cancel is secondary
