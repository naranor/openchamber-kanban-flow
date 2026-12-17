## ADDED Requirements

### Requirement: Comment and name errors are alerts

When `div.card-comment-error` or `div.card-comment-name-error` is shown it MUST have `role="alert"`. The Comment field MUST set `aria-invalid` and `aria-describedby` to the comment error when that error is shown. The Your name field MUST set `aria-invalid` and `aria-describedby` to the name error when that error is shown. Existing error strings MUST stay unchanged. Send and Save name behavior MUST stay unchanged.

#### Scenario: Comment failure is an alert on the field

- **WHEN** Send fails with `Comment text is required`
- **THEN** `div.card-comment-error` has `role="alert"` and text `Comment text is required`, and the Comment field is invalid and described by that node

#### Scenario: Name failure is an alert on the field

- **WHEN** Save name fails with `User label is required`
- **THEN** `div.card-comment-name-error` has `role="alert"` and text `User label is required`, and the Your name field is invalid and described by that node
