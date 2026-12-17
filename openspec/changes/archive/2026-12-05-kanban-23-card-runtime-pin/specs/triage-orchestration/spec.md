## ADDED Requirements

### Requirement: Triage preserves pin on survivors and omits on new children

Specify/decompose commands that rewrite an existing triage card MUST preserve that card’s `skills`, `model`, and `modelProvider` when present. Child cards created by decompose MUST omit pin fields unless create-wire explicitly sets them (no inherit).

#### Scenario: Decompose children omit pin

- **WHEN** a triage parent with `model: 'm1'` is decomposed into children
- **THEN** each new child omits `skills`, `model`, and `modelProvider` and the parent still has `model: 'm1'` if it remains

#### Scenario: Specify preserves pin on survivor

- **WHEN** a triage card with `skills: ['s1']` and `model: 'm1'` is specified into `todo`
- **THEN** the survivor still has the same `skills` and `model`
