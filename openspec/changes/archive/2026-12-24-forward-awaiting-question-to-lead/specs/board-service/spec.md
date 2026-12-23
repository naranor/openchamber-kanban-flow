## MODIFIED Requirements

### Requirement: Origin turns are sent once per event

Scan after catalog changes and on load. For a subscribed root, `card.completed` and its corresponding move to Done MUST produce one send; a direct move to Done without completion also produces one. Child completion MUST NOT send. A new `card.blocked` or `card.awaiting_input` on the root or a transitive descendant MUST produce one send to its origin. A Triage restatement of the same unresolved occurrence MUST be recorded without starting another origin turn. A fresh occurrence MUST remain deliverable even with identical wording. A dispatcher park MUST NOT generate an extra turn.

Preserve `Kanban root <cardId> is done.` with optional completion summary and attachment paths, and `Kanban card <cardId> is blocked.` with `Reason: <reason>` or `Reason: awaiting input (<kind>)`. When the `card.awaiting_input` event carries `questionText`, the prompt MUST append a third line `Question: <questionText>` with that string unchanged. When `questionText` is absent, the prompt MUST stay the two-line awaiting-input text. Prompts beyond the SDK's `GUEST_ATTACH_TEXT_MAX` MUST NOT be sent or claimed. Persist `originDeliveredSeqs` before sending, including paired move events, and retain claims after send errors. Recovery occurrence identity MUST remain stable across restarts and event renumbering.

#### Scenario: Blocked sends one turn with the reason

- **WHEN** a new unresolved cause first blocks an origin-linked card
- **THEN** the origin receives a single turn with that cause

#### Scenario: Exhausted park is one blocked turn

- **WHEN** an exhausted park produces both block and exhaustion events
- **THEN** only one Blocked turn is sent for the obstacle

#### Scenario: Restart does not repeat a claimed seq

- **WHEN** Triage confirms the same unresolved occurrence and the service reloads the catalog
- **THEN** the original block and its explanation remain visible with no further `sessions.send` for the occurrence

#### Scenario: A different attempt hits the same problem

- **WHEN** a new worker attempt reports the same text as a previously delivered block
- **THEN** that new occurrence is notified once rather than suppressed by text matching

#### Scenario: Root done sends one turn

- **WHEN** the root has a completion, a corresponding move and attachments
- **THEN** one prompt includes the summary and paths and reloading does not repeat it

#### Scenario: Question text is included in the origin turn

- **WHEN** an origin-linked card gets `card.awaiting_input` with `awaitingInput` `question` and `questionText` `Need a port map`
- **THEN** the origin prompt is `Kanban card <cardId> is blocked.\nReason: awaiting input (question)\nQuestion: Need a port map`

#### Scenario: Awaiting input without question text keeps the old prompt

- **WHEN** an origin-linked card gets `card.awaiting_input` with `awaitingInput` `question` and no `questionText`
- **THEN** the origin prompt is `Kanban card <cardId> is blocked.\nReason: awaiting input (question)`
