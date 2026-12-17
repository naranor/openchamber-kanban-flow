# agent-board-tools Specification

## MODIFIED Requirements

### Requirement: kanban_show tool

`kanban_show` MUST accept `{ cardId: string }`, call `GET /v1/cards/:id`, and on 404 return error content with no write. On 200 it MUST format content from show JSON including `{ id, title, description, status, comments, parents, runAttempts? }` where `runAttempts` is formatted oldest→newest (outcome, times, summary, handoff JSON when present) when set on the card (omit the block when absent); `comments` is `[]` when none; each parent is `{ id, title, columnId, completionSummary?, lastCompletedRun? }` with `completionSummary` included only when that key is set on the parent and the parent `columnId` is `done` or `archived`, and `lastCompletedRun?: { summary?: string, handoff?: CompletionHandoff }` using the same last-completed-attempt rule as session start (any parent column) or `completionSummary`-fallback (done/archived only) — omit when neither applies; handoff text MUST appear only inside run-attempt and `lastCompletedRun` structures, never as a top-level card `handoff` field. After the status/comments/parents/`runAttempts` block it MUST include `Review summary: <verbatim>` and `Review return reason: <verbatim>` only when those top-level keys are set on the requested card; it MUST never return them as `null`.

#### Scenario: Show returns locked fields including parent completion texts

- **WHEN** `kanban_show` runs for a card whose parents include a `done` card with `completionSummary` and a `todo` parent without one
- **THEN** content includes title, description, status, comments, both parents’ id/title/columnId, and `completionSummary` only for the done parent

#### Scenario: Show returns runAttempts and parent lastCompletedRun

- **WHEN** `kanban_show` runs for a card with two closed attempts and a parent with a last `completed` attempt carrying handoff
- **THEN** content lists attempts in order and each parent's `lastCompletedRun` after the parents block with pretty-printed handoff when set

#### Scenario: Unknown cardId fails without writing

- **WHEN** `kanban_show` runs for a missing card id
- **THEN** the tool returns error content and no document write occurs

### Requirement: kanban_complete tool

`kanban_complete` MUST accept `{ cardId: string, summary: string, handoff?: CompletionHandoff }`. Before discovery or HTTP it MUST reject non-blank checks: `summary.trim() === ''` → error content `Completion summary is required`; when `handoff` key is present and value is not a plain object → local error content `Completion handoff must be an object` with no HTTP call. For valid input it MUST `POST /v1/apply` `{ type: 'completeCard', input: { id: cardId, summary, ...(handoff included only when key present) } }` with no `nowIso`. Domain MUST move the card to `done`, set `completionSummary` to the verbatim `summary` string (trim used only for the emptiness check), run the locked complete/re-complete attempt algorithm in `run-history` (close-open / patch-last-completed without `card.run_ended` / append-closed with `card.run_ended`), enforce the Done open-parent gate with exact message `Cannot move card to Done while direct parents are open: …`, emit `card.completed` then `card.run_ended` only when the algorithm closes or appends a completed attempt, then primary `card.moved` then cascaded `card.moved` (`cascade: true`) in `moveCard` child order, and apply the same child `todo↔ready` cascades as `moveCard` to `done`. Empty object `{}` on wire MUST be stored on the attempt when sent.

The plugin MUST still register exactly eight tool ids; `APPLY_TYPES` count remains sixteen at the service.

#### Scenario: Complete requires summary and moves to done with cascades

- **WHEN** `kanban_complete` runs with a non-blank summary on a card whose close promotes a child `todo`→`ready`
- **THEN** the card is `done` with `completionSummary` set, events begin `[card.completed, card.run_ended, card.moved, …cascaded card.moved]` when an open attempt or appended closed row closes, child cascade matches `moveCard` to `done`

#### Scenario: Complete with optional handoff object

- **WHEN** `kanban_complete` runs with non-blank summary and `handoff: { howVerified: "ci" }` on a running card with an open attempt
- **THEN** apply succeeds, the closed attempt carries handoff, and tool content reports success

#### Scenario: Blank summary is rejected

- **WHEN** `kanban_complete` runs with blank summary
- **THEN** the error is `Completion summary is required` (via tool content) and the board is unchanged without HTTP

#### Scenario: Non-object handoff is rejected locally

- **WHEN** `kanban_complete` runs with `handoff: "x"`
- **THEN** tool content is `Completion handoff must be an object` and no HTTP request is sent

#### Scenario: Open parents block complete with Done move wording

- **WHEN** `kanban_complete` runs while a direct parent is open
- **THEN** the error matches `Cannot move card to Done while direct parents are open: …` and the board is unchanged

#### Scenario: Re-complete replaces completionSummary

- **WHEN** card `a` is already `done` with `completionSummary` `'Old'`, a closed `completed` attempt, and `kanban_complete` runs with summary `'New'` omitting `handoff`
- **THEN** the card stays `done` with `completionSummary` `'New'`, events are `[card.completed, card.moved, …cascades]` with no `card.run_ended`, and the last `completed` attempt summary becomes `'New'` with `handoff` omitted on that attempt