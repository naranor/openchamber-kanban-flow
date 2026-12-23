## ADDED Requirements

### Requirement: Manual triage run is not gated by dispatcher cap

Automatic triage claim MUST keep the living rule that unset `maxConcurrentRunning` starts nothing. `POST /v1/triage/run` MUST start the named triage card even when `maxConcurrentRunning` is unset. The manual route MUST still refuse a card that is already pending or attached. The manual route MUST count toward the living in-flight triage slot rules when a cap is set, and MUST NOT invent a new numeric limit. Dispatcher candidate order and create-into-triage wake MUST stay unchanged.

#### Scenario: Automatic claim stays off when cap is unset

- **WHEN** `maxConcurrentRunning` is unset and a triage card is eligible
- **THEN** a claim pass starts no triage session

#### Scenario: Manual run starts while cap is unset

- **WHEN** `maxConcurrentRunning` is unset and `POST /v1/triage/run` names an eligible triage card with a project
- **THEN** that one card starts and no other triage card is claimed by that request
