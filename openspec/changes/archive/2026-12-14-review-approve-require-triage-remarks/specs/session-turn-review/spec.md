## MODIFIED Requirements

### Requirement: turn-finished moves the card to Review or Blocked

For a matched card, `turn-finished` with `content.reply` a string and `content.reply.trim() !== ''` MUST apply `requestReview` with `summary` equal to `content.reply` verbatim, unless `openParentsOf(board, card.id).length > 0`; the reply is the worker's report and therefore lands in the card's `workReport`, never in `reviewSummary`. In that case, with no catch-and-retry, it MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to `Cannot move card to Review while direct parents are open: ` followed by each open parent as `"<title>" (<id>)` joined with `, `. `turn-finished` with a string reply where `reply.trim() === ''` MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to the exported constant `EMPTY_REPLY_REASON`, whose text is `Agent finished its turn with an empty reply`. `turn-finished` without `content`, or with a non-string `reply`, MUST be ignored with `console.error`: absent content means no transcript grant and MUST NOT be treated as an empty reply. No truncation is applied to `reply`; when `replyTruncated` is true the stored text is the delivered text with no added marker.

#### Scenario: Non-blank reply moves to Review with the reply as summary

- **WHEN** a `running` card with session `ses-1` and no open parents receives `turn-finished` with `reply: 'Done. All tests pass.'`
- **THEN** the card is in `review`, `workReport` equals `Done. All tests pass.`, `reviewSummary` is absent, its open run attempt is closed as `abandoned` with that summary, and one `board-changed` is emitted

#### Scenario: Blank reply moves to Blocked with the empty-reply text

- **WHEN** a `running` card receives `turn-finished` with `reply: '   '`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent finished its turn with an empty reply'`, and its open run attempt is closed as `blocked`

#### Scenario: Open direct parent blocks instead of reviewing

- **WHEN** a `running` card has a direct parent `p` titled `Parent` in `todo` and receives `turn-finished` with a non-blank reply
- **THEN** `requestReview` is not applied, the card is in `blocked` with `blockReason: 'Cannot move card to Review while direct parents are open: "Parent" (p)'`, and exactly one write and one `board-changed` occur

#### Scenario: Missing content is ignored, not blocked

- **WHEN** `turn-finished` arrives for a matching `running` card with no `content`, or with a non-string `reply`
- **THEN** the card stays in `running`, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Truncated reply round-trips unchanged

- **WHEN** `turn-finished` carries `reply` of 64000 characters with `replyTruncated: true`
- **THEN** after the write and a reload of the catalog `workReport.length === 64000`, equals the delivered text, and has no added marker
