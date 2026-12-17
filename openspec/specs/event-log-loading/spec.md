# event-log-loading Specification

## Purpose

TBD - created by archiving change review-approve-require-triage-remarks. Replace with a real purpose.

## Requirements

### Requirement: Event log load never fails

`deserializeEventLog` MUST NOT throw for any stored value. A stored value that is not a record with an `events` array MUST load as an empty log. Every entry of `events` that is not an object, has an unknown or non-string `kind`, or has malformed fields MUST be skipped. The remaining events MUST be stamped with contiguous `seq` values `1..n` in their stored order, ignoring the stored `seq` values. The catalog loader, which reads the same event arrays, MUST behave the same way. The load of a board, and every card operation that reads the log before saving (including appending events), MUST therefore succeed whatever the log contains. `serializeEventLog` MUST stay strict and MUST reject an unknown kind, because it only receives events produced by the domain. The set of known kinds MUST be a single exported list that the compiler checks for exhaustiveness against `BoardEvent['kind']`.

#### Scenario: Removed event kind does not break loading

- **WHEN** a stored log contains `card.created` (seq 1), `card.review_returned` (seq 2), and `card.moved` (seq 3)
- **THEN** loading returns two events, `card.created` with `seq 1` and `card.moved` with `seq 2`, and does not throw

#### Scenario: Malformed known event is skipped

- **WHEN** a stored log contains a valid `card.created`, then a `card.created` entry with a blank `cardId`, then a valid `card.moved`
- **THEN** loading returns the valid `card.created` with `seq 1` and the valid `card.moved` with `seq 2`, and does not throw

#### Scenario: Non-object entry is skipped

- **WHEN** a stored log contains `null` as an event entry between two valid events
- **THEN** loading returns the two valid events with `seq 1` and `seq 2`, and does not throw

#### Scenario: Broken sequence numbers do not break loading

- **WHEN** a stored log has valid events with `seq` values 1, 1, 5
- **THEN** loading returns the three events with `seq` 1, 2, 3, and does not throw

#### Scenario: Unreadable log shape loads as empty

- **WHEN** the stored log value is a string, or a record without an `events` array
- **THEN** loading returns an empty event list and does not throw

#### Scenario: Card operation succeeds over a damaged log

- **WHEN** the stored log contains a malformed entry and a card is moved
- **THEN** the move is saved, the new event is appended after the surviving events with the next `seq`, and no error is raised

#### Scenario: Serialization stays strict

- **WHEN** `serializeEventLog` receives an entry with kind `card.unknown`
- **THEN** it throws `Invalid event log in storage`
