## ADDED Requirements

### Requirement: Bulk status refuses review target

When bulk change status picker target is `review`, the surface MUST refuse the whole action before any apply with exact message `Use card detail to request or move to review`. Bulk flows MUST NOT invoke `requestReview`, `returnFromReview`, or review-handoff moves for multi-select.

#### Scenario: Review picker zero applies

- **WHEN** the user selects bulk change status and chooses `review`
- **THEN** zero card applies run and the bar shows `Use card detail to request or move to review`

---

### Requirement: Bulk status refuses running target

When bulk change status picker target is `running`, the surface MUST refuse the whole action before any apply with exact message `Start and dispatcher own running`. Bulk MUST NOT start sessions or move cards to `running`.

#### Scenario: Running picker zero applies

- **WHEN** the user selects bulk change status and chooses `running`
- **THEN** zero card applies run and the bar shows `Start and dispatcher own running`