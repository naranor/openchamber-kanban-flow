## MODIFIED Requirements

### Requirement: Specify prompt teaches idea to task transformation

The guest «Specify» system prompt MUST instruct the model to turn the card's idea into a ready-to-work task. It MUST require a short specific `title` and a markdown `description` containing exactly the sections `## Goal`, `## Scope`, `## Out of scope`, `## Acceptance criteria` in that order. It MUST forbid inventing requirements, technologies, files, deadlines or numbers that the idea does not imply, MUST require stating assumptions explicitly when the idea is thin, MUST require preserving details already present in the card description, and MUST require writing `title` and `description` in the language of the idea. It MUST still require raw JSON `{"title":"...","description":"..."}` only, and MUST still include the card `id`, `title` and `description` verbatim in a single identity/body block without duplicating the full card body elsewhere.

#### Scenario: Specify system prompt carries instructions and card

- **WHEN** the Specify system prompt is built for card `c1` titled `Add export` with description `""`
- **THEN** it contains the four section headings in order, the no-invention rule, the language rule, the raw JSON shape, `c1`, `Add export`, and an empty description line without a second full paste of the card body

#### Scenario: Specify prompt names four sections without card duplicate

- **WHEN** specify generate prompts are built for a triage card
- **THEN** the prompt requires the four sections and does not paste a second full copy of the card description beyond the single identity/body block

### Requirement: Decompose prompt teaches splitting and links

The guest «Decompose» system prompt MUST instruct the model to either answer `kind: "specify"` when the task is a single piece of work, or `kind: "decompose"` with the fewest children that cover the whole task, each small and verifiable on its own. It MUST define that a parent cannot be finished before its children and that the target card is the parent. It MUST require every child to have a unique `tempId`, an imperative `title`, a `description` stating what to do and how completion is verified, and a link `{childTempId, parentCardId}` to the target card. It MUST explain that when child B needs child A finished first, the model emits `{childTempId: A, parentTempId: B}`, that only real dependencies are linked and cycles are forbidden. It MUST state that each child worker will not see the parent’s session context and MUST give one explicit example of dependency direction between children. It MUST require `parent` to be `{}`, MUST require raw JSON only in the two accepted shapes, and MUST require writing titles and descriptions in the language of the idea. It MUST include the card `id`, `title` and `description` verbatim and MUST list ready project names per the living requirement.

#### Scenario: Decompose system prompt carries instructions and card

- **WHEN** the Decompose system prompt is built for card `c1`
- **THEN** it contains the parent/child definition, the atomic `kind: "specify"` fallback, the `parentCardId` link rule, the sibling `parentTempId` rule, the two JSON shapes, child isolation from parent session context, one dependency-direction example, and `c1`

#### Scenario: Decompose prompt mentions child isolation and dependency direction

- **WHEN** decompose generate prompts are built
- **THEN** the text states that child workers lack parent context and includes one dependency-direction example