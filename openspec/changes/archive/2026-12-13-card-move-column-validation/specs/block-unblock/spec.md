## MODIFIED Requirements

### Requirement: Domain function unblockCard

`unblockCard` MUST reject a missing card and a card not in `blocked` with the living messages. It MUST compute the living destination (review, ready, or todo), then replace it with `triage` when `triageSpecified` is not `true`, or with `todo` when that destination is `ready` and a direct child is unfinished. Success MUST omit `blockType` and `blockedFromReview`, keep `blockReason` and `blockRetryCount`, and append `card.unblocked` then `card.moved`.

#### Scenario: Unblock from review with closed parents returns review without summary

- **WHEN** a specified leaf blocked from `review` has closed parents and no unfinished direct children and `unblockCard` succeeds
- **THEN** the card is in `review` without `reviewSummary`, with `reviewReturnReason` unchanged if it was set

#### Scenario: Unblock keeps reason and count

- **WHEN** a specified blocked leaf with no unfinished direct children has `blockReason: "a"`, `blockRetryCount: 1` and `unblockCard` succeeds to `ready`
- **THEN** the card omits `blockType` and `blockedFromReview`, retains `blockReason: "a"` and `blockRetryCount: 1`

#### Scenario: Unblock of an unspecified card lands in Triage

- **WHEN** `unblockCard` runs for a blocked card without `triageSpecified`
- **THEN** `columnId` becomes `triage`

#### Scenario: Unblock skips Ready while a child is open

- **WHEN** a specified blocked card with closed parents has a direct child in `todo` and `unblockCard` succeeds
- **THEN** `columnId` is `todo`, not `ready`

### Requirement: Raw moveCard block parity

Raw `moveCard` into `blocked` MUST stay allowed when placement allows it, MUST close an open run as `blocked` without a summary, and MUST NOT set block fields. Raw leave of an active block MUST be allowed only to `triage`, MUST NOT emit `card.unblocked`, and MUST keep `blockReason` and `blockRetryCount`. Product UI MUST use that Triage `moveCard`. Other exits MUST use unblock, except complete to `done`.

#### Scenario: Raw move to blocked leaves retry fields untouched

- **WHEN** raw `moveCard` moves a specified running leaf with an open attempt to `blocked`
- **THEN** the attempt closes as `blocked` with no `summary`, and the card has no block retry fields set

#### Scenario: Raw move out of blocked keeps memory without card.unblocked

- **WHEN** raw `moveCard` moves a card from `blocked` to `triage` with `blockReason` and `blockRetryCount` set
- **THEN** the journal has no `card.unblocked`, and the card keeps `blockReason` and `blockRetryCount`

#### Scenario: Raw move out of blocked to Ready is refused

- **WHEN** raw `moveCard` moves that card to `ready`
- **THEN** it throws `Cannot move card out of Blocked until the error is resolved`
