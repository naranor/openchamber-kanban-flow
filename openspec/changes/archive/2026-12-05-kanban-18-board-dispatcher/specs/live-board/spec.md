## ADDED Requirements

### Requirement: Dispatcher does not re-own live reload

Dispatcher mutations MUST emit `kanban-flow.board-changed` through the existing single write helper path (one emit per write-helper call; a guest apply plus a later mutating pass MAY emit twice). This change MUST NOT introduce a second document-reload owner; panel/page continue to reload per living live-board rules. While `scheduleBusy` or `dispatcherSettingsBusy` is set, live reload MUST preserve those in-flight UI states like living `triageBusy`. Running cards started by the dispatcher MUST use the existing live session status projection.

#### Scenario: Claim emit reloads open surfaces

- **WHEN** a dispatcher claim mutates a board while a surface is open
- **THEN** a `board-changed` emit occurs for that write and the open surface reloads through the living listener
