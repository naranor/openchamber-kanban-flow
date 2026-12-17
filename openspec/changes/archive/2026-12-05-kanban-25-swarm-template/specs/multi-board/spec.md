## ADDED Requirements

### Requirement: Swarm apply is boardSlug scoped

Guest swarm apply MUST send the selected `boardSlug`. Switching board selection while the swarm form is open MUST abandon the form without writing. While a swarm apply for slug S is in flight, switching away from S MUST NOT apply that response into another board’s renderer; returning to S MUST reload from the service (ignore stale responses when the load token advanced).

#### Scenario: Apply uses selected board slug

- **WHEN** the user submits swarm on selected board `alpha`
- **THEN** `POST /v1/apply` body includes `boardSlug: "alpha"`

#### Scenario: Switching board abandons open swarm form

- **WHEN** the swarm form is open on board `alpha` and the user selects board `beta`
- **THEN** the swarm form is abandoned without a write for `alpha`

#### Scenario: Stale swarm response ignored after switch

- **WHEN** a swarm apply for `alpha` is in flight and the user switches to `beta` before the response returns
- **THEN** the `alpha` response MUST NOT mutate the `beta` board renderer
