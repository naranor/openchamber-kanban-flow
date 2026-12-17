# hotspot-comments Specification

## Purpose

Hotspot-prefixed comments mark file paths on cards; when the same path appears on two or more hotspot comments on a board, eligible cards offer a single idempotent action to create or open a triage follow-up card titled and described with that path.

## Requirements

### Requirement: Hotspot prefix and path extraction

A comment text is a hotspot iff it starts with the exact case-sensitive prefix `hotspot:` and the suffix `path` (all characters after the prefix) satisfies `path.trim() !== ''`. The extracted path MUST be the suffix string as stored, without trimming for extraction. Two hotspot comments share a path iff their extracted path strings are equal by exact string equality (no case fold, no path normalize, no trim for equality).

#### Scenario: Prefix is case-sensitive

- **WHEN** comment text is `Hotspot:src/foo.ts` or ` hotspot:src/foo.ts`
- **THEN** it is not a hotspot

#### Scenario: Empty path suffix is not a hotspot

- **WHEN** comment text is `hotspot:` or `hotspot:   `
- **THEN** it is not a hotspot

#### Scenario: Paths with surrounding spaces differ

- **WHEN** one comment is `hotspot: src/a` and another is `hotspot:src/a`
- **THEN** they are different paths for counting and matching

### Requirement: Board-wide threshold for actions

On the active board document for a guest apply or UI render, the system MUST count hotspot comments across all cards (human and agent). When a path’s count is greater than or equal to 2, that path is action-eligible. A card shows the file-card action for a path only when the card has at least one hotspot comment with that path and the path is action-eligible.

#### Scenario: Single hotspot does not enable action

- **WHEN** only one hotspot comment on the board references path `src/x.ts`
- **THEN** no card shows «Create card for file» for `src/x.ts`

#### Scenario: Two cards same path enable action on both

- **WHEN** card `a` and card `b` each have a hotspot comment with path `src/x.ts`
- **THEN** both cards show the action for `src/x.ts`

### Requirement: ensureHotspotFileCard composite

Guest authorized `POST /v1/apply` MUST accept `command.type === 'ensureHotspotFileCard'` with `input: { path: string }` where `path` is the verbatim path string from the action. When a task already exists with `title === path` and `description === path`, the service MUST return HTTP 200 with top-level `cardId` equal to that task’s id, MUST NOT call the document write helper, and MUST NOT emit `kanban-flow.board-changed`. Otherwise the service MUST expand to `createCard` in `triage` with `title === path` and `idempotencyKey` equal to the string `hotspot-file:` concatenated with `path` (idempotency key trimming follows living `createCard` rules only on the key string), then `updateCard` on the created id with `description === path` and `priorityText === ''`, in one `applyBoardCommandChain` with one write and one emit. The success response MUST include top-level `cardId`.

#### Scenario: First confirm creates triage card

- **WHEN** no task has both title and description equal to `src/f.ts` and apply runs with `path: 'src/f.ts'`
- **THEN** exactly one new task exists in `triage` with title and description `src/f.ts` and the response `cardId` references it

#### Scenario: Repeat confirm opens existing

- **WHEN** a task already has title and description `src/f.ts` and apply runs again with `path: 'src/f.ts'`
- **THEN** board and event bytes are unchanged, no emit occurs, and `cardId` is the existing task id

### Requirement: Guest UI markers and open detail

Panel and page MUST mark hotspot comment rows with class `card-comment-hotspot` and `data-testid="hotspot-comment"`. The action button MUST have label exactly `Create card for file` and `data-testid="hotspot-file-action"`. On successful apply with `cardId`, the surface MUST call `openDetail(cardId)`. `boardReady.ts` MUST contain zero `saveBoard(` calls.

#### Scenario: Success opens detail

- **WHEN** the user confirms the action and apply returns `cardId: 'c1'`
- **THEN** the detail view shows card `c1`

### Requirement: Hotspot create uses chrome confirm not window confirm

Creating a card from a hotspot file action that requires confirmation MUST use the shared chrome confirm helper and MUST NOT call `window.confirm`. Hotspot action errors MUST use `role="alert"` and `--oc-error-text`.

#### Scenario: Hotspot confirm is chrome dialog

- **WHEN** the user activates a hotspot action that needs confirmation
- **THEN** a chrome confirm dialog is shown and `window.confirm` is not called
