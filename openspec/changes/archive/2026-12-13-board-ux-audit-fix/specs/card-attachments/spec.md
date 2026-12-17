## ADDED Requirements

### Requirement: Attachment file input is labeled

The attachment file picker MUST have an accessible name via a visible label or `aria-label`. It MUST NOT be an unlabeled file input.

#### Scenario: File input has a name

- **WHEN** card attachments controls are painted
- **THEN** the file input exposes an accessible name

---

### Requirement: Attachment errors use error-text alerts

Attachment error messages MUST use `var(--oc-error-text)` and `role="alert"` per surface-form-chrome. Remove attachment MUST continue to use the chrome confirm helper (not `window.confirm`).

#### Scenario: Remove still uses chrome confirm

- **WHEN** the user removes an attachment
- **THEN** a chrome confirm dialog is shown and `window.confirm` is not called
