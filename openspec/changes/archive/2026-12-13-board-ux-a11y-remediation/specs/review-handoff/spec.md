## ADDED Requirements

### Requirement: Review textarea has a visible required label

The request-review textarea MUST have a visible label whose text includes `Review summary` and `required`. The request-changes textarea MUST have a visible label whose text includes `Return reason` and `required`. A placeholder or `aria-label` alone MUST NOT satisfy the visible label. Confirm and Cancel command routing MUST stay unchanged.

#### Scenario: Request review shows Review summary

- **WHEN** a running card opens Request review
- **THEN** the textarea has a visible label that includes `Review summary` and `required`

#### Scenario: Request changes shows Return reason

- **WHEN** a review card opens Request changes
- **THEN** the textarea has a visible label that includes `Return reason` and `required`

---

### Requirement: Review errors alert and Cancel stays available

Blank input, domain errors, and apply failures MUST show in `.card-review-prompt-error` with `role="alert"`. The textarea MUST set `aria-invalid` and `aria-describedby` to that error. Cancel MUST stay enabled while the review apply is in flight and MUST dismiss without apply, ignoring that result. The dialog MUST follow `surface-form-chrome` for accessible name and card title in the heading. The living ban on `focus()` and `scrollIntoView` in the review prompt path MUST remain.

#### Scenario: Blank review text alerts

- **WHEN** the user confirms either prompt with blank text
- **THEN** the prompt stays open, the error has `role="alert"`, and no review apply runs

#### Scenario: Cancel during review apply

- **WHEN** Confirm is in flight and the user activates Cancel
- **THEN** the prompt closes and that in-flight request does not move the card
