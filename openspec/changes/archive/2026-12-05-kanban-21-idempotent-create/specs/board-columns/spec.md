## ADDED Requirements

### Requirement: Interactive inventory unchanged for idempotency key

This slice MUST NOT add an idempotency key control to the column create form on panel or page. The living interactive control inventory for create remains Title / Create / Cancel only. Dual-surface create behavior for humans is otherwise unchanged.

#### Scenario: No new create-form control

- **WHEN** the panel and page interactive create-form controls are inventoried
- **THEN** no idempotency key input, button, or label is present
