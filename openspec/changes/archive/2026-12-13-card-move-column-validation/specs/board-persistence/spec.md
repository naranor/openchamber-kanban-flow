## ADDED Requirements

### Requirement: TaskCard triageSpecified marker

`TaskCard` MAY include `triageSpecified?: true` and MUST omit it otherwise. Any stored value other than `true` MUST throw `Invalid task record: malformed fields`. Serialize MUST write `true` only, immediately after `triageDecomposedChildIds` or in that slot. `recordTriageSpecified` MUST set the marker and `updatedAtIso` and MUST NOT change `columnId`. `createCard` and journal load MUST NOT set or infer the marker.

#### Scenario: Marker round-trips only as true

- **WHEN** a task with `triageSpecified: true` is serialized and deserialized
- **THEN** the key is `true` and a task without the key stays without the key

#### Scenario: False marker is rejected

- **WHEN** stored JSON has `triageSpecified: false`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: recordTriageSpecified sets the marker

- **WHEN** `recordTriageSpecified` runs for card `a` in `triage`
- **THEN** the card still has `columnId` `triage`, `triageSpecified` is `true`, `updatedAtIso` is the command timestamp, and the appended event is `card.triage_specified`
