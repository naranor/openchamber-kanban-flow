## ADDED Requirements

### Requirement: Empty dispatcher fields mean unset

Each dispatcher number field MUST show a visible hint that an empty value leaves that setting unset. Saving an empty trimmed field MUST send null for that key and MUST omit the stored number. The UI MUST NOT invent a numeric default for an empty field. Domain `setBoardDispatcherSettings` semantics MUST stay unchanged.

#### Scenario: Empty global cap saves unset

- **WHEN** the user clears Max concurrent running and saves
- **THEN** the apply sends null for that key and the board omits `maxConcurrentRunning`

#### Scenario: Hint is visible

- **WHEN** Board settings is open
- **THEN** each dispatcher number field shows a visible hint that empty means unset

---

### Requirement: Dispatcher errors use visible labels

Validation messages for dispatcher fields MUST name the visible label. The labels MUST stay `Max concurrent running`, `Max concurrent per project`, `Dispatch failure limit`, `Claim hold time (milliseconds)`, and `Max attachment size (bytes)`. The message MUST NOT use the camelCase property id as the human text. The error MUST follow the `surface-form-chrome` alert and invalid-field pattern.

#### Scenario: Bad integer names the label

- **WHEN** the user enters `abc` in Max concurrent running and saves
- **THEN** the error text includes `Max concurrent running` and does not include `maxConcurrentRunning`

---

### Requirement: Settings Cancel drops dispatcher drafts

Cancel and backdrop close of the board-settings dialog MUST close it without calling `setBoardDispatcherSettings` and MUST discard unsaved dispatcher drafts. The next open MUST show the saved board values. While a save is in flight, Cancel MUST stay enabled. A result from a cancelled save generation MUST NOT write those drafts back or reopen the dialog.

#### Scenario: Cancel restores saved values

- **WHEN** the user edits Claim hold time, presses Cancel, and opens Board settings again
- **THEN** the field shows the saved board value and no settings apply ran

#### Scenario: Cancel during save ignores the stale result

- **WHEN** Save is in flight and the user presses Cancel before it settles
- **THEN** the dialog closes and the later response does not change the discarded draft
