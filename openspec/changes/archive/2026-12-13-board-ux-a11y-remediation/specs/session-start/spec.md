## ADDED Requirements

### Requirement: Repeat card press closes detail instead of opening the session

A repeat click, Enter, or Space on the already open view-mode card MUST close detail per `card-editing` and MUST NOT call `submitOpenSession` or `onOpenCardSession`. The `Open session` button MUST remain the control that calls `submitOpenSession` when `assigneeSessionId` is set. `holdsDrafts` and `sessionBusy` MUST still block that repeat press. This requirement MUST replace the living Session section UI repeat-press clause.

#### Scenario: Repeat press does not open the session

- **WHEN** a running card shows `Open session` and the user presses the same card again while detail is open and idle
- **THEN** detail closes and `host.openSession` is not called

#### Scenario: Open session button still opens the host session

- **WHEN** the user activates `Open session`
- **THEN** `onOpenCardSession` runs and `host.openSession` is called once
