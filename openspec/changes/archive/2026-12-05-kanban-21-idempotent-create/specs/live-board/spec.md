## ADDED Requirements

### Requirement: Replay create does not emit board-changed

A keyed create **replay** MUST NOT emit `kanban-flow.board-changed`, MUST NOT call `setBadge`, and MUST NOT write `kanban-flow.unread-cursors`. A first (mutating) create MUST continue to emit once after successful persist so open surfaces reload via the living live-board path.

#### Scenario: First create still reloads open surfaces

- **WHEN** an unkeyed or first keyed create succeeds
- **THEN** `kanban-flow.board-changed` is emitted once and an open guest surface reloads through the living subscription

#### Scenario: Replay create leaves open surfaces idle

- **WHEN** a keyed create replays without writing
- **THEN** no `kanban-flow.board-changed` is emitted, `setBadge` is not called for that apply, and `kanban-flow.unread-cursors` is not written for that apply
