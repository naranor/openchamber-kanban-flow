## MODIFIED Requirements

### Requirement: Manifest subscribes the service to terminal turn events

The manifest contract (`sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'], content: true }`, `sessionControl: { content: true, answers: true }`, unchanged `capabilities`) is stated in `board-service`. For this capability `openchamber.engines.openchamber` MUST equal `>=2.8.0`.

#### Scenario: Manifest parses with sessionEvents under the SDK parser

- **WHEN** `package.json` is parsed by the SDK manifest parser
- **THEN** parsing succeeds, `toPublicSessionEvents` returns `{ events: ['turn-finished','turn-failed','permission-asked','question-asked'], content: true }`, and `requestedGuestCapabilities(contributes)` includes `transcript`, `sessionControl`, and `sessionAnswers`

#### Scenario: Engines floor is asserted

- **WHEN** `package.json` `openchamber.engines.openchamber` is read
- **THEN** it equals `>=2.8.0`
