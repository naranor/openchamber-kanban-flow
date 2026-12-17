## MODIFIED Requirements

### Requirement: Run attempt writers and leave-from-running outcomes

Open attempts MUST be created **only** by successful `startCardSession`, appending `{ startedAtIso: nowIso, sessionId: input.sessionId }`, and by successful `resumeBlockedSession`, appending `{ startedAtIso: nowIso, sessionId: <the card's existing assigneeSessionId> }`. Plain `moveCard` into `running` MUST NOT open an attempt.

On leave-from-`running`: if an open attempt exists, it MUST be closed; if none exists, the domain MUST NOT append a synthetic row.

| Path | Attempt effect |
| --- | --- |
| `startCardSession` success | Append open `{ startedAtIso, sessionId }`; set `assigneeSessionId` verbatim |
| `resumeBlockedSession` success | Append open `{ startedAtIso, sessionId }` with the existing `assigneeSessionId`; `assigneeSessionId` unchanged |
| `blockAwaitingInput` | Close open (if any) → `blocked`, `summary` = `Waiting for user input: <kind>` |
| `completeCard` | See complete algorithm requirement; MUST omit all block memory fields on success |
| `blockCard` typed blocked/triage path | Close open (if any) → `blocked`, `summary` = verbatim block reason |
| `blockCard` dependency→`todo` from `running` | Close open (if any) → `abandoned`, `summary` omitted |
| `unblockCard` | MUST NOT open or close attempts |
| `moveCard` `running`→`blocked` | Close open (if any) → `blocked`, `summary` omitted |
| `moveCard` other leave-`running` | Close open (if any) → `abandoned`, `summary` omitted |
| `requestReview` | Close open (if any) → `abandoned`, `summary` = review summary verbatim |
| `clearCardAssignee` with open attempt | Throw `Card has an open run attempt; leave running first` |
| Return-from-review, heartbeat, filters, comments, link parents | MUST NOT open or close attempts; return-from-review MUST NOT touch `blockRetryCount` |

Only `completeCard` MUST yield `outcome: 'completed'`. Raw `moveCard` to `done` from `running` MUST close an open attempt as `abandoned` (and MUST NOT set `completionSummary`).

#### Scenario: Start appends open attempt only via startCardSession

- **WHEN** `startCardSession` succeeds on a ready card and when plain `moveCard` moves a card into `running`
- **THEN** the start path appends one open attempt with `sessionId` verbatim and no `outcome`, and the plain move does not append or change `runAttempts`

#### Scenario: Resume appends an open attempt on the existing session

- **WHEN** `resumeBlockedSession` succeeds on a blocked card with `assigneeSessionId: 'ses-1'` and one closed attempt
- **THEN** `runAttempts` has two entries, the last is open with `sessionId: 'ses-1'`, and the first is unchanged

#### Scenario: Leave to blocked closes as blocked without summary

- **WHEN** a card in `running` with an open attempt is moved to `blocked` via `moveCard`
- **THEN** the last attempt closes with `outcome: 'blocked'`, `endedAtIso: nowIso`, and no `summary` key

#### Scenario: Leave without open attempt is silent

- **WHEN** a card in `running` with no open attempt (empty or absent `runAttempts`) is moved to `todo`
- **THEN** the move succeeds, `runAttempts` is unchanged, and no synthetic attempt row is appended

#### Scenario: Request review closes with abandoned and review summary

- **WHEN** `requestReview` runs on a running card with an open attempt and summary `"Ship it"`
- **THEN** the open attempt closes with `outcome: 'abandoned'`, `summary: "Ship it"`, and the card moves to `review` with `reviewSummary` set separately

#### Scenario: Typed block from running sets blocked summary

- **WHEN** `blockCard` succeeds on a running card with an open attempt and reason `"Need creds"`
- **THEN** the last attempt closes with `outcome: 'blocked'`, `summary: "Need creds"`, and events include `card.run_ended` before `card.blocked`

#### Scenario: Dependency todo from running abandons without summary

- **WHEN** `blockCard` with `blockType: 'dependency'` runs from `running` with an open parent
- **THEN** the open attempt closes with `outcome: 'abandoned'` and no `summary` key

#### Scenario: Unblock does not touch attempts

- **WHEN** `unblockCard` succeeds on a blocked card with closed `runAttempts`
- **THEN** `runAttempts` is unchanged and no `card.run_ended` is emitted
