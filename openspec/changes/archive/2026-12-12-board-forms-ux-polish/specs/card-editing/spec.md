## ADDED Requirements

### Requirement: Detail section groups on both surfaces

View-mode `section.card-detail` MUST follow `surface-form-chrome` section groups (`card-detail-primary`, `card-detail-work`, `card-detail-relations`, `card-detail-discussion`). Edit mode MUST keep Title, Description, Priority, Agent settings disclosure, Save (primary), and Cancel (secondary).

#### Scenario: Groups present in view mode

- **WHEN** a card detail opens in view mode
- **THEN** the four group containers exist in primary → work → relations → discussion order

### Requirement: Gate prompts leave the detail drawer body

When complete, block, or review prompts are open, their prompt roots MUST mount per `surface-form-chrome` gate-dialog rules and MUST NOT be descendants of `section.card-detail`. Escape ordering and `holdsDrafts` semantics for those prompts MUST remain as in the living Detail panel requirement.

#### Scenario: No complete prompt under detail

- **WHEN** complete prompt state is set for the open card
- **THEN** `section.card-detail` contains no `div.card-complete-prompt` child
