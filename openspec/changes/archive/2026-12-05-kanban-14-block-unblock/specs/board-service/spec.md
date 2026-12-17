# board-service Specification

## MODIFIED Requirements

### Requirement: Document routes, migrate, apply mutex, and emit

The service MUST expose:
- `GET /v1/document`: missing file → **404** JSON (no board body); present → **200** `{ board, events }` (no emit).
- `GET /v1/cards/:id`: missing card → 404; else **200** show JSON with `{ id, title, description, status, comments, parents, runAttempts?, reviewSummary?, reviewReturnReason?, blockType?, blockReason?, blockRetryCount?, blockedFromReview? }` where each parent includes `{ id, title, columnId, completionSummary?, lastCompletedRun? }` per `run-history` / `agent-board-tools` (`lastCompletedRun` from last `completed` attempt on any parent column or `completionSummary` fallback when parent is `done`/`archived` only; omit when neither applies; no top-level card `handoff` field); optional block keys MUST be omitted when unset, never `null`; no emit.
- `POST /v1/migrate`: creates the document **only** via exclusive create; body `{ board?: unknown, events?: unknown }` where **absent** means the property is omitted. **Empty board side** = omitted. **Empty events side** = omitted OR JSON `null` OR `[]` (treated as empty log after parse). Both sides empty (board omitted and events omitted, `null`, or `[]`) → empty board + empty events, create success. One side present as a non-empty candidate (valid parsed board, or events payload that is not an empty-log candidate) while the other side is **omitted** (not while the other is `null`/`[]` alone) → 400, no file. Board omitted with events `null` or `[]` → empty create success. Present but failing parser → 400, no file. Create success → single write helper + emit `kanban-flow.board-changed` `{ at: nowIso }`. Existing file → 200 no-op, no write, no emit.
- `POST /v1/apply`: if document missing → 404 (`Board document is missing; open the board once to migrate`), no create, no emit. Body `{ command: ApplyCommandWire }` where `ApplyCommandWire.type` MUST be one of exactly eighteen values: `createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `startCardSession`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `returnFromReview`, `blockCard`, and `unblockCard`. Wire MUST omit `nowIso` always and omit `id` on create; if either is present → 400, no write, no emit. Service injects `nowIso` and create `id` via deps before `applyBoardCommand`. `completeCard` wire MUST be exactly `{ type: 'completeCard', input: { id: string, summary: string, handoff?: unknown } }` where if `handoff` is present it MUST be a JSON object (not array/null/primitive) else `Invalid apply wire` with 400. `blockCard` wire MUST be exactly `{ type: 'blockCard', input: { id: string, reason: string, blockType?: 'needs_input'|'dependency'|'capability' } }` with **only** those input keys. `unblockCard` wire MUST be exactly `{ type: 'unblockCard', input: { id: string } }` with **only** `id`. `startCardSession` wire unchanged: `{ id, projectId, sessionId }`. `requestReview` and `returnFromReview` wires unchanged. A malformed wire, including a present `nowIso`, an extra destination or input key, or a missing/non-string required field, MUST return `Invalid apply wire` with status 400, no write, and no emit. Well-typed blank review or block reason text MUST reach the domain and return its exact domain error. Domain/guard failures → 400/404 with `Error.message`, no write, no emit. Success → single write helper + emit.

`APPLY_TYPES` MUST contain exactly eighteen values listed above. The wire MUST omit `nowIso`; create MUST omit `id`. Living review and complete wires MUST remain as specified in prior slices plus `blockCard` / `unblockCard` as above. The service MUST inject `nowIso` through dependencies before applying the domain command.

#### Scenario: Missing document returns 404 and apply refuses to create

- **WHEN** `board-document.json` is absent and a client calls `GET /v1/document` or `POST /v1/apply`
- **THEN** both respond 404, apply does not create a file, and no emit occurs

#### Scenario: Atomic migrate create-if-absent with empty keys

- **WHEN** two concurrent migrate POSTs send both keys omitted while the file is absent
- **THEN** exactly one exclusive create wins, the winner emits `kanban-flow.board-changed`, the loser is a no-overwrite success, and the document holds an empty board and empty events

#### Scenario: Partial migrate payload is rejected

- **WHEN** migrate posts a valid parsed board and omits the `events` property entirely (or posts valid parsed events and omits `board` entirely)
- **THEN** the response is 400, no file is created, and no emit occurs

#### Scenario: Empty events candidates allow empty create

- **WHEN** migrate posts with `board` omitted and `events` equal to `null`, `[]`, or omitted entirely while the file is absent
- **THEN** the response creates the document with an empty board and empty events, emits once, and a subsequent `GET /v1/document` returns 200

#### Scenario: Apply injects clocks and serializes writers

- **WHEN** two concurrent apply commands run after a document exists
- **THEN** both complete without overlapping RMW, each successful apply emits once, and create/comment/block payloads without client `id`/`nowIso` still persist valid timestamps and ids

#### Scenario: Complete wire accepts optional handoff object

- **WHEN** `POST /v1/apply` sends `{ type: 'completeCard', input: { id: 'a', summary: 'Done', handoff: { changedFiles: 'x' } } }` without `nowIso`
- **THEN** apply succeeds, injects `nowIso`, persists board and events, and emits `kanban-flow.board-changed`

#### Scenario: Complete wire rejects non-object handoff

- **WHEN** apply sends `handoff: []` or `handoff: "x"` on `completeCard`
- **THEN** response is 400 `Invalid apply wire` with no write and no emit

#### Scenario: Show route returns runAttempts and parent lastCompletedRun

- **WHEN** `GET /v1/cards/:id` runs for a card with `runAttempts` and a parent with a last completed attempt
- **THEN** 200 JSON includes `runAttempts` when set and each parent's optional `lastCompletedRun` per locked rules with no top-level `handoff` on the card

#### Scenario: Block wire rejects extra keys

- **WHEN** apply sends `{ type: 'blockCard', input: { id: 'a', reason: 'x', nowIso: 't' } }`
- **THEN** response is 400 `Invalid apply wire` with no write and no emit

#### Scenario: Show route returns optional block fields

- **WHEN** `GET /v1/cards/:id` runs for a card with `blockReason` and `blockRetryCount` set outside `blocked`
- **THEN** 200 JSON includes those keys and omits unset block keys

#### Scenario: Block domain blank reason returns exact error

- **WHEN** apply sends well-typed `blockCard` with `reason: '   '`
- **THEN** response is 400 with message `Block reason is required` and no write occurs