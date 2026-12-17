## ADDED Requirements

### Requirement: Attachment apply types do not wake dispatcher

`wakeModeAfterApply` for `setMaxAttachmentBytes` and for `removeCardAttachment` MUST enqueue neither claim nor stale passes. Attachment HTTP POST MUST NOT enqueue dispatcher passes. Attachment catalog RMW MUST still share the living service `enqueue` mutex with dispatcher ticks so concurrent catalog writes stay serialized.

#### Scenario: setMaxAttachmentBytes wakes neither

- **WHEN** `setMaxAttachmentBytes` successfully updates a board
- **THEN** no claim or stale dispatcher pass is enqueued for that apply

#### Scenario: removeCardAttachment wakes neither

- **WHEN** `removeCardAttachment` succeeds
- **THEN** no claim or stale dispatcher pass is enqueued for that apply
