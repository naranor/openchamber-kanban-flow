## ADDED Requirements

### Requirement: Detail section card-attachments in view mode

Card detail view mode MUST mount `section.card-attachments` after living detail sections that precede comments/events (immediately before `section.card-comments` when present, else before `section.card-events`) listing each attachment’s name, byteLength, and id. The section MUST offer Add (file picker → base64 → `POST /v1/attachments` via `host.serviceRequest` with `boardSlug`), Remove (confirm → `removeCardAttachment` apply), and download/open via GET as specified by `card-attachments`. Edit mode MUST omit `section.card-attachments`. `DetailState` MUST track attachment busy/error fields; `holdsDrafts` MUST treat attachment busy like other detail busies. Success MUST re-render from the returned board without storing content bytes in detail state.

#### Scenario: View mode shows attachments before comments

- **WHEN** a card with attachments is opened in view mode
- **THEN** `section.card-attachments` is mounted and lists name, byteLength, and id for each record

#### Scenario: Edit mode omits attachments

- **WHEN** the detail panel enters description edit mode
- **THEN** `section.card-attachments` is not present

#### Scenario: Attachment busy holds drafts

- **WHEN** an attachment Add or Remove is in flight (`attachmentBusy`)
- **THEN** `holdsDrafts` is true and card press / Escape follow living busy rules
