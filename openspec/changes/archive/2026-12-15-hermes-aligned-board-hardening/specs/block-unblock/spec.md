## MODIFIED Requirements

### Requirement: Domain function blockCard

The domain MUST export `BlockCardInput`, `UnblockCardInput`, `blockCard`, and `unblockCard` from `src/domain/index.ts`.

`BlockCardInput` MUST be `{ readonly id: string; readonly reason: string; readonly nowIso: string; readonly blockType?: BlockType }`. Callers on the wire MUST omit `nowIso`; the service injects it.

`blockCard(board, input)` MUST validate in this exact order:
1. Missing card → `Card not found: <id>`
2. `reason.trim()` empty → `Block reason is required`
3. `blockType` key present and not one of the three literals → `Invalid block type`
4. Card already in `blocked` → `Card is already blocked`
5. Card in `done` or `archived` → `Card cannot be blocked from Done or Archived`

Let `effectiveType = input.blockType ?? 'needs_input'`.

**Dependency + open parents:** when `effectiveType === 'dependency'` and `openParentsOf(board, input.id)` is non-empty, the command MUST move the card to `todo` via the same cascade path as `moveCard` into `todo`, MUST NOT set `blocked`, MUST NOT create or increment `blockRetryCount`, MUST NOT set or change `blockReason`, `blockType`, or `blockedFromReview` for this transition (prior block memory MUST remain unchanged), and MUST NOT emit `card.blocked`. If leaving `running`, it MUST close any open attempt as `abandoned` with `summary` omitted and MUST omit `assigneeSessionId`. Events MUST be `card.run_ended` (when applicable), primary `card.moved`, then cascaded `card.moved` with `cascade: true` in child order.

**Else typed landing:** when `effectiveType === 'dependency'` and `openParentsOf` is empty, rewrite `effectiveType` to `'needs_input'`. Destination MUST always be `blocked` (never auto-route to `triage`). Set `blockReason` to verbatim `input.reason`, `blockType` to `effectiveType`, `blockedFromReview: true` iff source column was `review` else omit that key, and `blockRetryCount = (card.blockRetryCount ?? 0) + 1` (informational only; MUST NOT drive destination).

Leaving `review` via typed block MUST omit `reviewSummary` and `workReport`. Leaving `running` on the typed blocked path MUST close any open attempt with `outcome: 'blocked'`, `endedAtIso: nowIso`, and `summary` equal to verbatim block reason; when no open attempt exists, MUST NOT append a synthetic row. Leaving `running` MUST omit `assigneeSessionId` (awaiting-input paths in `waiting-input-session-resume` keep the session and MUST NOT use this typed `blockCard` leave-running clear).

`blockCard` MUST preserve `assigneeProjectId` and `runAttempts` except the explicit close when leaving `running`. Typed path event append order MUST be `card.run_ended` (if open closed), then `card.blocked`, then primary `card.moved`, then cascades when applicable. `card.blocked` MUST carry `destination: 'blocked'`.

#### Scenario: First block of reason R lands blocked with count one

- **WHEN** a card with no prior block memory receives typed `blockCard` with reason `"wait"` and omitted `blockType`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'`, `blockReason: "wait"`, and `blockRetryCount: 1`

#### Scenario: Same reason after unblock routes to triage not blocked

- **WHEN** a card had `blockReason: "wait"`, `blockRetryCount: 1`, was unblocked keeping memory, then receives typed `blockCard` with reason `"wait"`
- **THEN** the card is in `blocked` with `blockRetryCount: 2`, `blockType: 'needs_input'`, and is not moved to `triage`

#### Scenario: Exact match treats spaced reason as different

- **WHEN** prior memory has `blockReason: "wait"` and `blockRetryCount: 1` after unblock, then typed `blockCard` runs with reason `" wait "`
- **THEN** the card lands in `blocked` with `blockRetryCount: 2` for the new reason text, not triage

#### Scenario: Dependency with open parent moves todo without card.blocked

- **WHEN** a card with prior `blockReason` and `blockRetryCount: 2` receives `blockCard` with `blockType: 'dependency'` while a direct parent is open
- **THEN** the card moves to `todo` with unchanged block memory, no `card.blocked` event, and cascades match `moveCard` to `todo`

#### Scenario: Dependency without open parent records needs_input blocked

- **WHEN** `blockCard` runs with `blockType: 'dependency'` and no open direct parents
- **THEN** the card lands in `blocked` with `blockType: 'needs_input'` on the card and effective type `needs_input` in `card.blocked`

#### Scenario: Already in triage same reason reapplies without count change

- **WHEN** a card in `triage` with `blockRetryCount: 1` and `blockReason: "x"` receives typed `blockCard` with reason `"x"`
- **THEN** it lands in `blocked` with `blockRetryCount: 2`, `blockReason: "x"`, and events still append

#### Scenario: Dependency without open parents same reason goes to triage

- **WHEN** a card with `blockReason: "wait"` and `blockRetryCount: 1` receives `blockCard` with `blockType: 'dependency'`, reason `"wait"`, and no open parents
- **THEN** effective type is `needs_input`, destination is `blocked` with `blockRetryCount: 2`, and `card.blocked` carries `destination: 'blocked'`

#### Scenario: Already blocked rejects with exact error

- **WHEN** `blockCard` runs on a card already in `blocked`
- **THEN** it throws `Card is already blocked` with no board mutation

#### Scenario: Block from done or archived rejects with exact error

- **WHEN** `blockCard` runs on a card in `done` or `archived`
- **THEN** it throws `Card cannot be blocked from Done or Archived` with no board mutation

#### Scenario: Invalid block type rejects with exact error

- **WHEN** `blockCard` runs with `blockType` set to a string that is not one of the three literals
- **THEN** it throws `Invalid block type` with no board mutation

#### Scenario: Different reason after unblock starts new streak

- **WHEN** a card was unblocked keeping `blockReason: "wait"` and `blockRetryCount: 1`, then receives typed `blockCard` with reason `"other"`
- **THEN** the card lands in `blocked` with `blockReason: "other"` and `blockRetryCount: 2`

#### Scenario: Leave running clears session id

- **WHEN** a `running` card with `assigneeSessionId` receives typed `blockCard`
- **THEN** the resulting card omits `assigneeSessionId`

## ADDED Requirements

### Requirement: Block retry count is informational on tile and show

`blockRetryCount` MUST NOT trigger automatic column moves. When the key is set on a card, both surfaces MUST show it on the board tile (human-readable label naming the count) and `kanban_show` MUST continue to include `Block retry count: <n>`. Unblock, reject review, and approve review MUST NOT clear or reset `blockRetryCount`. `completeCard` MUST clear block memory including `blockRetryCount` per existing `completeCard clears block memory`.

#### Scenario: Tile shows count without auto triage

- **WHEN** a blocked card has `blockRetryCount: 3`
- **THEN** the tile displays the count and the card remains in `blocked`