## ADDED Requirements

### Requirement: Specify prompt teaches idea to task transformation

The guest «Specify» system prompt MUST instruct the model to turn the card's idea into a ready-to-work task. It MUST require a short specific `title` and a markdown `description` containing exactly the sections `## Goal`, `## Scope`, `## Out of scope`, `## Acceptance criteria` in that order. It MUST forbid inventing requirements, technologies, files, deadlines or numbers that the idea does not imply, MUST require stating assumptions explicitly when the idea is thin, MUST require preserving details already present in the card description, and MUST require writing `title` and `description` in the language of the idea. It MUST still require raw JSON `{"title":"...","description":"..."}` only, and MUST still include the card `id`, `title` and `description` verbatim.

#### Scenario: Specify system prompt carries instructions and card

- **WHEN** the Specify system prompt is built for card `c1` titled `Add export` with description `""`
- **THEN** it contains the four section headings in order, the no-invention rule, the language rule, the raw JSON shape, `c1`, `Add export`, and an empty description line

---

### Requirement: Decompose prompt teaches splitting and links

The guest «Decompose» system prompt MUST instruct the model to either answer `kind: "specify"` when the task is a single piece of work, or `kind: "decompose"` with the fewest children that cover the whole task, each small and verifiable on its own. It MUST define that a parent cannot be finished before its children and that the target card is the parent. It MUST require every child to have a unique `tempId`, an imperative `title`, a `description` stating what to do and how completion is verified, and a link `{childTempId, parentCardId}` to the target card. It MUST explain that when child B needs child A finished first, the model emits `{childTempId: A, parentTempId: B}`, that only real dependencies are linked and cycles are forbidden. It MUST require `parent` to be `{}`, MUST require raw JSON only in the two accepted shapes, and MUST require writing titles and descriptions in the language of the idea. It MUST include the card `id`, `title` and `description` verbatim.

#### Scenario: Decompose system prompt carries instructions and card

- **WHEN** the Decompose system prompt is built for card `c1`
- **THEN** it contains the parent/child definition, the atomic `kind: "specify"` fallback, the `parentCardId` link rule, the sibling `parentTempId` rule, the two JSON shapes, and `c1`

---

### Requirement: Decompose prompt lists ready project names

The guest «Decompose» system prompt MUST list the `name` of every project in the ready projects list passed to the builder and MUST state that `projectName` must be exactly one of those names or omitted. When the list is empty the prompt MUST state that no projects are available and `projectName` must be omitted. The existing projects gate and exact-name resolution MUST remain the enforcement.

#### Scenario: Project names appear in the prompt

- **WHEN** the Decompose system prompt is built with projects named `Alpha` and `Beta`
- **THEN** it lists `Alpha` and `Beta` and requires `projectName` to be one of them or omitted

#### Scenario: Empty project list forbids projectName

- **WHEN** the Decompose system prompt is built with no projects
- **THEN** it states no projects are available and `projectName` must be omitted

---

### Requirement: Triage user prompt is never empty

The `prompt` passed to `host.generate` for «Specify», «Decompose» and auto-decompose MUST be built from the card `title` and `description`, MUST contain a `Title:` line and a `Description:` line (the description line is present even when the description is empty), and MUST therefore be a non-empty string for every card. Product code MUST NOT pass `card.description` alone as the prompt.

#### Scenario: Fresh card with empty description sends a non-empty prompt

- **WHEN** «Specify» runs for a card with title `Add export` and description `""`
- **THEN** the `host.generate` request `prompt` contains `Title: Add export` and a `Description:` line and is not empty

#### Scenario: Decompose sends the same user prompt shape

- **WHEN** «Decompose» runs for a card with title `Add export` and description `""` and projects are ready
- **THEN** the `host.generate` request `prompt` equals the Specify user prompt for the same card
