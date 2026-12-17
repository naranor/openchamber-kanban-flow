## Design Summary

Triage «Specify» and «Decompose» today send one-line system prompts and pass `card.description` as the user prompt. For a fresh card the description is empty, so OpenChamber rejects the call with `Prompt must be 1 to 64000 characters`. The model also gets no guidance on what the transformation means.

Replace both prompts with two dedicated, purpose-built prompts:

- **Specify prompt**: turns a raw idea (often only a title) into a ready-to-work task. Output is `{"title","description"}`. The description uses fixed markdown sections: `Goal`, `Scope`, `Out of scope`, `Acceptance criteria`. The model must not invent requirements beyond the idea; where the idea is thin it keeps sections short and states assumptions explicitly.
- **Decompose prompt**: splits a task into small, independent, verifiable child tasks with dependency links. Output is either `kind: "decompose"` (children + links) or `kind: "specify"` when the task is atomic. The prompt lists the ready project names so `projectName` can be assigned; `projectName` must be one of them or omitted.

Both prompts keep the card `id`, `title`, `description` verbatim (existing contract), and the user prompt becomes a non-empty block built from title and description, so the empty-description rejection disappears.

Link semantics the Decompose prompt must teach: a **parent** is the card that cannot finish until its **children** are done. Decomposing card `P` makes every new child a child of `P` (`parentCardId`). If sub-task B needs sub-task A done first, then A is a child of B (`childTempId: A`, `parentTempId: B`).

Language rule: instructions are English; the model answers in the language of the card's idea.

## Alternatives Considered

### Alternative A: Longer system prompt only, user prompt = title
- **Approach**: Keep the prompt builders, expand text, pass `card.title` as user prompt.
- **Pros**: Smallest diff.
- **Cons**: Whitespace-only title still breaks; description is duplicated nowhere in the user turn; no clean place for the project list.
- **Why not chosen**: Leaves the empty-prompt class of failure open.

### Alternative B: Dedicated prompt builders with system instructions and a composed user prompt
- **Approach**: Two builders in `src/domain/triageGuest.ts` returning `{ system, prompt }`; the system part carries the instructions and the card block, the prompt part carries the idea (title + description). Decompose also receives the ready project names.
- **Pros**: Fixes the bug structurally, testable pure functions, teaches the model the transformation, keeps JSON contracts and parsers unchanged.
- **Cons**: Touches the guest handlers and the prompt-contract requirement in the spec.
- **Why not chosen**: Chosen.

### Alternative C: Prompts stored in user-editable board settings
- **Approach**: Let the board owner edit the prompts.
- **Pros**: Tunable without a release.
- **Cons**: New storage, UI, validation; needs defaults (forbidden without a spec); out of scope for the request.
- **Why not chosen**: Not requested, large surface.

## Agreed Approach

Alternative B. Pure builders in `src/domain/triageGuest.ts` (no DOM, no SDK), consumed by `onTriageSpecify`, `onTriageDecompose` and the auto-decompose path in `src/ui/boardReady.ts`. Parsers and the service wire contracts stay unchanged.

## Key Decisions

- Response language matches the idea; instruction text is English.
- Specify description uses fixed markdown sections: Goal, Scope, Out of scope, Acceptance criteria.
- Decompose prompt includes the ready project names; `projectName` must be one of them or omitted. Projects are already guaranteed `ready` by the existing projects gate.
- The user prompt is always non-empty: title plus description (description section present even when empty).
- No `maxOutputTokens`, no retries, no new limits (existing spec).
- The new prompts must not tell the model to produce more than the JSON shapes already accepted by the parsers.
- Existing requirement «Generate prompts include card identity and body» stays: system prompt still carries id, title, description.

## Open Questions

- None blocking. Prompt wording quality is checked by structural tests only (required sections and keywords); real model behavior is checked manually.
