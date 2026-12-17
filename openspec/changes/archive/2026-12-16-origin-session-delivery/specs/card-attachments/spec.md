## ADDED Requirements

### Requirement: Done turn lists root attachment paths

An origin done turn MUST list attachment paths only for the subscription root, in stored attachment order. Each line MUST be the string returned by `attachmentAbsolutePath(dataDir, relativePath)`. Paths for descendant cards MUST NOT be included. When `attachmentAbsolutePath` throws `Attachment path escapes data directory`, that done event MUST NOT be claimed and MUST NOT be sent.

#### Scenario: Root file path is absolute and contained

- **WHEN** root `c1` has attachment `a1` with `relativePath` `attachments/a1` and the root is completed
- **THEN** the single done prompt contains the absolute path of `attachments/a1` under the service data dir and does not contain a child card's attachment path

#### Scenario: Escaping metadata does not send

- **WHEN** the root attachment `relativePath` resolves outside the data dir
- **THEN** `sessions.send` is not called for that done event and the seq is not added to `originDeliveredSeqs`
