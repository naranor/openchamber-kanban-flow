## ADDED Requirements

### Requirement: Dispatcher fields group with unit helpers

Inside Board settings, dispatcher fields MUST be visually grouped (concurrency caps together; claim hold; attachment size) and MUST show units in the label or an adjacent helper (milliseconds, bytes) without inventing default numeric values. Empty MUST continue to mean unset per living rules. Helper note text MUST use `var(--oc-muted)` (not `--oc-muted-fg`).

#### Scenario: Claim hold shows milliseconds

- **WHEN** Board settings is open
- **THEN** the claim hold field label or helper includes milliseconds

#### Scenario: Note uses muted token

- **WHEN** `panel/style.css` styles `.board-dispatcher-settings-note`
- **THEN** it uses `var(--oc-muted)` and does not reference `--oc-muted-fg`
