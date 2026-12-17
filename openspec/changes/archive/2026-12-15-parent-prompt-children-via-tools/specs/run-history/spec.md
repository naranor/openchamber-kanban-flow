## ADDED Requirements

### Requirement: Child index and tool-fetch directive at parent session start

`buildSessionStartPrompt(board, card, boardSlug)` and `buildSessionStartPromptWithPin(board, card, boardSlug)` MUST accept a non-blank `boardSlug` string and MUST pass it through unchanged into the prompt body. When `childCardsOf(board, card.id)` is empty, the prompt MUST NOT contain a `Children:` section and MUST NOT contain the child tool-fetch directive. When the card has one or more direct children, after any parent-run blocks and before the `Description:` section (or before `Comments:` when description is blank), the prompt MUST emit, in order:

1. A `Children:` line listing every direct child from `childCardsOf` in that function's order as `"<title>" (<id>)` joined with `, `.
2. A blank-line-separated instruction block whose exact text MUST be:

```
Child results:
You MUST obtain each listed child's work results with the board tools before finishing this card. Call kanban_show with boardSlug "<boardSlug>" and cardId set to that child's id to read workReport, completionSummary, comments, runAttempts, and other show fields. Do not assume the Children list alone is the work product — process those fetched results as this card's job.
```

where `<boardSlug>` is the `boardSlug` argument verbatim. The start prompt MUST NOT embed any child's `workReport`, `completionSummary`, `reviewSummary`, run attempt bodies, handoff JSON, or comment text. Parent-run blocks for parents of the started card MUST remain as specified in `Parent last-completed run context at child start`. Oversize handling MUST stay: if the built prompt exceeds `GUEST_ATTACH_TEXT_MAX`, `validateStartSessionInput` MUST reject with the living oversize error and MUST NOT truncate. Every product call site (guest start, dispatcher, service session start) MUST pass the active board slug into `buildSessionStartPromptWithPin`.

#### Scenario: Parent with two children gets index and directive only

- **WHEN** card `p` has direct children `c1` titled `Alpha` and `c2` titled `Beta`, both `done` with non-blank `workReport` values, and `buildSessionStartPrompt` runs with `boardSlug: "ops"`
- **THEN** the prompt contains `Children: "Alpha" (c1), "Beta" (c2)`, contains `boardSlug "ops"` inside the Child results instruction, contains the MUST obtain/process directive naming `kanban_show`, and does not contain either child's `workReport` text

#### Scenario: Card without children omits child sections

- **WHEN** `buildSessionStartPrompt` runs for a card with no direct children
- **THEN** the prompt has no `Children:` line and no `Child results:` block

#### Scenario: Child index does not omit open children

- **WHEN** a parent has one child in `todo` and one in `done`
- **THEN** both appear on the `Children:` line in `childCardsOf` order
