## MODIFIED Requirements

### Requirement: Domain session start rules and prompt formatting

The domain (`src/domain/board.ts`, re-exported through `src/domain/index.ts`) MUST export `ReadyToStartCard`, `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt`, and `buildSessionStartPromptWithPin`, with zero DOM, `Date`, `crypto`, or `@openchamber/sdk` imports. Living validation and `startCardSession` transition rules remain. `buildSessionStartPrompt(board, card, boardSlug)` MUST format, in order:

1. A static protocol block naming terminal tools `kanban_complete`, `kanban_request_review`, and `kanban_block`, and stating that `kanban_heartbeat` with optional note is optional progress signaling for long steps.
2. `boardSlug` and `cardId` for the card’s board context.
3. Living deterministic task sections (title, card identity, priority, parents, parent-run handoff, description, comments).
4. When present: review return / `reviewSummary` text, last `blockReason` / `blockType`, and previous `runAttempts` (oldest→newest: outcome, times, summary) with **no** truncation or retention cap in this change.

`buildSessionStartPromptWithPin` MUST prepend skills as today then the enriched prompt. All start bounds MUST measure WithPin text; oversized prompts fail start bounds explicitly (MUST NOT silently truncate history).

#### Scenario: validateCardReadyToStart and startCardSession check order and state transition

- **WHEN** `validateCardReadyToStart` and `startCardSession` run through living failure and success cases including a card that also has `skills` and `model`
- **THEN** living precedence holds and success preserves pin fields on the running card

#### Scenario: buildSessionStartPrompt formats deterministic task context

- **WHEN** `buildSessionStartPrompt` runs for a full card and a minimal card
- **THEN** living section formatting holds and the prompt includes board slug and card id

#### Scenario: buildSessionStartPrompt includes parent run handoff

- **WHEN** a child card starts and a parent has a closed `completed` attempt with summary and handoff
- **THEN** the living prompt contains parent-run summary and pretty-printed handoff

#### Scenario: WithPin wraps living prompt

- **WHEN** `buildSessionStartPromptWithPin` runs for a card with `skills: ['a']`
- **THEN** the result starts with the Skills header and ends with the living prompt body

#### Scenario: Prompt always includes boardSlug and cardId

- **WHEN** `buildSessionStartPrompt` runs for any ready card
- **THEN** the prompt text includes the board slug and the card id

#### Scenario: Prompt includes protocol terminal tools

- **WHEN** `buildSessionStartPrompt` runs
- **THEN** the prompt names `kanban_complete`, `kanban_request_review`, and `kanban_block`

#### Scenario: Prompt includes prior block and attempts without truncation

- **WHEN** a card has `blockReason`, `reviewSummary`, and three closed run attempts
- **THEN** the prompt includes those texts and all three attempts in order

#### Scenario: WithPin wraps enriched prompt

- **WHEN** `buildSessionStartPromptWithPin` runs for a card with `skills: ['a']`
- **THEN** the result starts with the Skills header and ends with the enriched prompt body