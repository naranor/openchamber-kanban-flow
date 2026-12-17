## ADDED Requirements

### Requirement: Triage actions are readable secondary defaults

Specify and Decompose MUST remain activatable and MUST use variants that stay readable under surface-form-chrome (SDK tint default or outline/secondary). They MUST NOT rely on an unreadable solid primary+`primary-text` pairing. Triage errors MUST use `role="alert"` and `--oc-error-text`.

#### Scenario: Triage error is an alert

- **WHEN** a triage action fails with a message
- **THEN** the error node has `role="alert"` and uses error-text styling
