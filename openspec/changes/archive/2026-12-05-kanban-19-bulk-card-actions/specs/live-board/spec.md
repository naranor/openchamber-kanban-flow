## ADDED Requirements

### Requirement: Own-apply cursor after deleteCard uses returned events

After each successful own apply including `deleteCard`, the guest surface MUST set `cursor[boardSlug]` to `max(seq)` over the apply response `events` array, or `0` when the array is empty, then MUST recompute the panel unread badge using living live-board rules. For `deleteCard` the cursor MUST be derived from the full replaced journal in the response, not from the pre-delete event array or a stale local max.

#### Scenario: Cursor follows pruned journal max seq

- **WHEN** own `deleteCard` returns events with max `seq` of `12` after renumber
- **THEN** unread cursor for that slug is `12` and the panel badge is recomputed

#### Scenario: Empty journal after delete yields zero cursor

- **WHEN** own `deleteCard` returns an empty `events` array
- **THEN** unread cursor for that slug is `0` and the panel badge is recomputed

---

### Requirement: deleteCard response seq contiguous after renumber

Guest live merge after `deleteCard` MUST treat response `events` as authoritative. Each event `seq` MUST satisfy contiguous `1..n` after domain `renumberEventSeqs` on the replaced journal.

#### Scenario: Returned events have no seq gaps

- **WHEN** `deleteCard` succeeds with `m` events in the response
- **THEN** every `seq` from `1` through `m` appears exactly once