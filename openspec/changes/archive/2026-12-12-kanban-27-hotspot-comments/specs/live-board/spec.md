## ADDED Requirements

### Requirement: Hotspot file action opens detail after apply

When `onEnsureHotspotFileCard` succeeds through the service apply path, the acting surface MUST navigate detail to the returned `cardId` via the same `openDetail` helper used for card press navigation, without an extra `saveBoard(` write.

#### Scenario: Emit plus open detail

- **WHEN** apply mutates the board and returns `cardId: 'new1'`
- **THEN** the renderer opens detail for `new1` and refreshes from the apply outcome per living `applyAndSave` rules