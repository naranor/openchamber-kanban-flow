## ADDED Requirements

### Requirement: Block type labels stay human-readable in view and prompt

Stored block type `needs_input` MUST display as `Needs input` (or the same human label already used in the block-type select) in view-mode block memory and in any block prompt summary. Raw enum ids MUST NOT be the only visible label.

#### Scenario: View shows Needs input

- **WHEN** a blocked card with type `needs_input` is open in view mode
- **THEN** the visible block type text includes `Needs input` and does not show only `needs_input`

---

### Requirement: Block prompt primary names the action

The block gate primary control MUST use action-named copy such as `Confirm block`, not bare `Confirm`.

#### Scenario: Confirm block label

- **WHEN** the block prompt is open
- **THEN** the primary control text includes `block` (case-insensitive)
