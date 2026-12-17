## ADDED Requirements

### Requirement: Runtime pin is boardSlug-scoped

Pin fields and `POST /v1/session/start` MUST apply only to the selected `boardSlug`. A card on another board with the same id or pin strings MUST NOT appear or be started via the wrong slug.

#### Scenario: Session start uses boardSlug

- **WHEN** `POST /v1/session/start` runs with `boardSlug: 'alpha'` and `cardId` that exists only on `beta`
- **THEN** the service reports card-not-found for `alpha` and does not start a session from `beta`
