## ADDED Requirements

### Requirement: Dependencies preserve runtime pin and canonical keys

`linkCardParent` and `unlinkCardParent` MUST preserve `skills`, `model`, and `modelProvider` when present and MUST NOT recompute them from parents. Canonical task key order in dependency and persistence docs MUST insert `skills`, `model`, `modelProvider` immediately after `tenant`.

#### Scenario: Link preserves pin

- **WHEN** a child has `skills: ['s1']` and `model: 'm1'` and a parent is linked or unlinked
- **THEN** the child still has the same `skills` and `model`
