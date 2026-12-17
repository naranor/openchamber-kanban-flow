## ADDED Requirements

### Requirement: Review commands use boardSlug

`requestReview` and `returnFromReview` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Review prompts MUST operate on that board’s card only.

#### Scenario: Request review sends boardSlug

- **WHEN** the user requests review on a running card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card moves to `review`
