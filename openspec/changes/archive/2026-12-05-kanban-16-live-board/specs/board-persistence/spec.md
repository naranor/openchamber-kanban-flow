## ADDED Requirements

### Requirement: Contiguous event seq on every BoardEvent

Every `BoardEvent` variant (card events and board lifecycle events) MUST include required `seq: number`. A board’s `events` array MUST satisfy `events[i].seq === i + 1` for every index `i` (integer `≥ 1`, unique, contiguous). Domain and catalog append paths MUST assign `seq` through one shared helper that stamps each newly appended event as `priorLength + 1` in append order. `deserializeEventLog` / event parsers MUST reject missing, non-integer, non-positive, duplicate, or non-contiguous `seq` with `Invalid event record: malformed fields` (or the living malformed-event error). Serializers MUST emit `seq` on every event. Timeline formatting (`section.card-events`) MUST ignore `seq` for display text. This slice MUST NOT add an event UUID `id` field.

#### Scenario: New append gets next seq

- **WHEN** a board with three valid events (`seq` 1..3) applies a command that appends two events
- **THEN** the appended events have `seq` 4 and 5 and the log remains contiguous

#### Scenario: Missing seq rejected by guest parser

- **WHEN** `deserializeEventLog` receives an otherwise valid `card.moved` without `seq`
- **THEN** parsing throws a malformed event error and does not accept the log

#### Scenario: Timeline ignores seq

- **WHEN** `section.card-events` renders a `card.moved` from `todo` to `done` with `seq: 3`
- **THEN** the visible label does not contain the characters `seq` or the digit sequence as a standalone seq marker (formatter output matches living move labels and omits the numeric `seq` field)
