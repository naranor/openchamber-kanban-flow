## ADDED Requirements

### Requirement: Attachment events use existing board-changed reload

Attachment mutations (`POST /v1/attachments`, `removeCardAttachment`, `setMaxAttachmentBytes`) MUST rely on the living `kanban-flow.board-changed` guest reload path. They MUST NOT introduce a separate live poll. Attachment events MUST NOT increment the panel unread badge and MUST NOT alter session snapshots or live-status labeling for `running` cards.

#### Scenario: Attachment add reloads open board

- **WHEN** a foreign client attaches a file and the service emits `board-changed`
- **THEN** an open guest surface reloads the document through the living path and shows the new attachment metadata

#### Scenario: Attachment events do not set unread badge

- **WHEN** only `card.attachment_added` or `card.attachment_removed` events arrive while the panel is closed
- **THEN** the panel unread badge is unchanged by those events alone

#### Scenario: Mixed journal still counts terminal moves

- **WHEN** the closed panel’s unread journal includes both `card.attachment_added` and a living terminal `card.moved` into `done` or `blocked`
- **THEN** the unread badge still counts the terminal move and ignores the attachment event for badge purposes
