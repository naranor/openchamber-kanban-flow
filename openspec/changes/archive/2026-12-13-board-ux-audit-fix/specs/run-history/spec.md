## ADDED Requirements

### Requirement: Optional complete fields start collapsed

In the complete gate dialog, the required summary field MUST be visible immediately. Changed files, how verified, and remaining risk MUST start inside a collapsed disclosure labeled for optional handoff detail. Confirm MUST remain reachable without expanding that disclosure. Confirm button text MUST name the action (for example `Confirm complete`), not bare `Confirm`.

#### Scenario: Optional handoff starts collapsed

- **WHEN** the complete prompt opens
- **THEN** summary is visible and the three optional handoff fields are behind a collapsed disclosure

#### Scenario: Confirm names the action

- **WHEN** the complete prompt is open
- **THEN** the primary control text includes `complete` (case-insensitive) rather than only `Confirm`

---

### Requirement: Run history uses human display times

Card run entries MUST show times through the same human display formatter used for comments (`formatDisplayTime` or equivalent). Handoff payloads MUST NOT be shown as a raw `JSON.stringify` dump; each present handoff field MUST render as a labeled line.

#### Scenario: Run time is human-readable

- **WHEN** a card with a prior run is open and Runs is visible
- **THEN** the run timestamp is not a raw ISO-only dump without formatting

#### Scenario: Handoff is not JSON.stringify

- **WHEN** a run has handoff summary text
- **THEN** the UI does not display the exact output of `JSON.stringify` on the handoff object as the only presentation
