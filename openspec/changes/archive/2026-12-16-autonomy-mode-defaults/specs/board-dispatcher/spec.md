## ADDED Requirements

### Requirement: Autonomy profile control in board settings

The board-settings dispatcher section MUST offer a control labeled `Apply autonomy profile` that applies `applyAutonomyProfile` for the selected board. While that apply is in flight, the control MUST follow the same busy/disable pattern as Save dispatcher settings. On success, dispatcher drafts MUST refresh from the saved board. The control MUST NOT write `defaultProjectId`. Opening Board settings MUST NOT apply the profile by itself.

#### Scenario: Owner applies the profile from settings

- **WHEN** Board settings is open and the owner activates Apply autonomy profile
- **THEN** the surface applies `applyAutonomyProfile` once for the selected board and drafts show the four profile values while the Default project draft stays as it was
