## ADDED Requirements

### Requirement: Hotspot create uses chrome confirm not window confirm

Creating a card from a hotspot file action that requires confirmation MUST use the shared chrome confirm helper and MUST NOT call `window.confirm`. Hotspot action errors MUST use `role="alert"` and `--oc-error-text`.

#### Scenario: Hotspot confirm is chrome dialog

- **WHEN** the user activates a hotspot action that needs confirmation
- **THEN** a chrome confirm dialog is shown and `window.confirm` is not called
