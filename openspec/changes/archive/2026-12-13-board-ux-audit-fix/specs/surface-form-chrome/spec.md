## ADDED Requirements

### Requirement: Primary and destructive button token pairing

Guest styles MUST NOT paint a solid `var(--oc-primary)` fill with `color: var(--oc-primary-text)`, and MUST NOT paint a solid `var(--oc-error)` fill with `color: var(--oc-error-text)`. Where a solid primary fill is used, the text color MUST be `var(--oc-primary-fg)`. Otherwise primary actions MUST keep the `@openchamber/sdk/ui` default tint treatment (`--oc-primary-text` on the SDK primary tint). Destructive actions MUST keep the SDK destructive tint treatment unless a solid fill is paired with a foreground token that contrasts on `--oc-error`. Colors MUST come only from host `--oc-*` tokens.

#### Scenario: Solid primary uses primary-fg

- **WHEN** `panel/style.css` declares a solid `--oc-primary` background on an `oc-sdk-btn` default variant
- **THEN** that rule sets `color` to `var(--oc-primary-fg)` and not `var(--oc-primary-text)`

#### Scenario: No solid error plus error-text pair

- **WHEN** `panel/style.css` is read for destructive button overrides
- **THEN** it does not pair a solid `--oc-error` background with `color: var(--oc-error-text)`

---

### Requirement: Ghost actions stay discoverable at rest

Ghost/secondary Cancel, Close, and Clear actions that use `data-variant='ghost'` MUST remain quieter than primary actions and MUST still show a resting affordance (visible border or raised surface using `--oc-*` tokens) so they are recognizable without hover. They MUST NOT rely on hover alone for discoverability.

#### Scenario: Ghost Cancel is visible without hover

- **WHEN** a chrome dialog shows Cancel as ghost
- **THEN** Cancel is visually distinct from plain body text while the pointer is not hovering

---

### Requirement: Chrome controls share the SDK button language

Lifecycle and board-chrome triggers that are `<button>` elements (Board actions open, Create board, Rename board, Archive board, Restore boards open, Board settings open, Select cards, Swarm template toggle) MUST use `oc-sdk oc-sdk-btn` classes (or `mountButton`) so they share the same visual language as other guest actions. The stylesheet MUST NOT leave those triggers as unstyled native buttons beside SDK buttons.

#### Scenario: Board actions open uses SDK button classes

- **WHEN** the Board actions control is painted
- **THEN** it carries `oc-sdk-btn` (or is created via `mountButton`)

#### Scenario: Select cards uses SDK button classes

- **WHEN** Select cards is painted
- **THEN** it carries `oc-sdk-btn` (or is created via `mountButton`)

---

### Requirement: Escape cancels card edit mode

While card detail is in Edit mode, pressing Escape MUST cancel edit (same outcome as Cancel) and MUST restore view mode without applying. Escape MUST NOT be swallowed solely because Edit is open.

#### Scenario: Escape leaves edit without save

- **WHEN** detail is in Edit mode with a dirty title draft and the user presses Escape
- **THEN** view mode returns and the unsaved title is not applied

---

### Requirement: Destructive confirm focuses Cancel first

When a destructive chrome confirm dialog opens (bulk delete or any confirm whose primary is destructive), initial focus MUST land on Cancel, not on the destructive primary. Cancel MUST remain available.

#### Scenario: Delete confirm focuses Cancel

- **WHEN** the bulk delete confirm dialog opens
- **THEN** focus is on Cancel

---

### Requirement: Guest error text uses error tokens and alerts

Guest error nodes for schedule, assignee, session, triage, dependencies, hotspot actions, attachments, detail, move, and lifecycle MUST use `var(--oc-error-text)` (not `--oc-danger` or muted fallbacks) and MUST expose `role="alert"` when they show a message. Where a field is invalid, the control MUST be associated (`aria-invalid` / `aria-describedby` or SDK `error`) per living gate patterns.

#### Scenario: Attachment error uses error-text

- **WHEN** an attachment error is shown
- **THEN** its color uses `var(--oc-error-text)` and the node has `role="alert"`

#### Scenario: Stylesheet drops oc-danger

- **WHEN** `panel/style.css` is read
- **THEN** it does not reference `--oc-danger`

---

## MODIFIED Requirements

### Requirement: Compact filter toolbar

`div.board-filters-controls` MUST remain a compact toolbar (wrapping allowed) hosting always-visible Search plus a Filters disclosure that contains project filter, tenant filter, Show archived, and Select cards. It MUST NOT host Auto-decompose or dispatcher fields. CSS MUST keep the toolbar visually secondary to `.board-columns`.

#### Scenario: Toolbar omits dispatcher

- **WHEN** `section.board-filters` is inspected with settings closed
- **THEN** `.board-filters-controls` does not contain Save dispatcher settings

#### Scenario: Toolbar uses Filters disclosure

- **WHEN** `section.board-filters` is inspected with no active non-search filters
- **THEN** project, tenant, archived, and select-mode controls are not all forced visible outside a Filters disclosure
