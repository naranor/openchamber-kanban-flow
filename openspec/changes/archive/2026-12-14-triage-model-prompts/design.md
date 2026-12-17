## Context

`src/domain/triageGuest.ts` builds the system prompts for guest «Specify» and «Decompose» and parses the model reply. `src/ui/boardReady.ts` calls `generateText(host, { prompt, system })` with `prompt: card.description`. For a fresh card the description is `""`, and OpenChamber rejects empty prompts (`Prompt must be 1 to 64000 characters`). The system prompts only name the JSON shape. Decompose never sees project names, so `projectName` cannot be filled. Parsers, wire commands and the service are correct and stay untouched.

Goal-loop already uses the pattern: pure builders in `src/domain/goalLoop.ts` (`buildGoalJudgeSystemPrompt`, `buildGoalJudgePrompt`) consumed by `src/ui/goalLoop.ts`.

## Goals / Non-Goals

**Goals:**
- Dedicated Specify prompt that teaches idea → title + sectioned description.
- Dedicated Decompose prompt that teaches splitting, parent/child link semantics, dependency ordering, atomic fallback to `kind: "specify"`, and project assignment from a given list.
- User prompt is never empty.
- Pure, testable builders in the domain layer.

**Non-Goals:**
- No change to JSON output shapes, parsers, wire types, service, storage or UI.
- No user-editable prompts, no new settings, no defaults.
- No limits (`maxOutputTokens`, child count caps, retries).
- No change to Swarm or goal-loop prompts.

## Decisions

1. **Builders stay in `src/domain/triageGuest.ts`.** New signatures:
   - `buildSpecifySystemPrompt(card)`: Specify instructions + card block.
   - `buildDecomposeSystemPrompt(card, projects)`: Decompose instructions + project list + card block.
   - `buildTriageUserPrompt(card)`: `Title: …` and `Description: …` lines (description line present even when empty), shared by both flows.
   Why: matches goal-loop, keeps `boardReady.ts` free of prompt text, allows exact string tests. Alternative (inline strings in `boardReady.ts`) rejected: untestable and mixes UI with domain rules.

2. **Card block stays in the system prompt** (`Card id`, `Card title`, `Card description`) to keep the existing requirement «Generate prompts include card identity and body». The user prompt repeats title and description as the idea being transformed. The duplication is deliberate: the system prompt carries identity, the user turn carries the task.

3. **Specify description sections are fixed**: `## Goal`, `## Scope`, `## Out of scope`, `## Acceptance criteria`. Thin ideas get short sections and explicit `Assumption:` lines instead of invented requirements. Why: user chose fixed sections; stable shape for cards.

4. **Decompose link semantics are spelled out.** A parent cannot finish before its children. Every child gets `{childTempId, parentCardId}` (service requires it). Sibling ordering: if B needs A done first, A is a child of B: `{childTempId: A, parentTempId: B}`. Only real dependencies are linked; no cycles.

5. **Atomic fallback.** The prompt tells the model to answer `kind: "specify"` when the task is a single piece of work. This reuses the existing parse and apply path.

6. **Project list.** `buildDecomposeSystemPrompt` lists `project.name` for every project in the ready list. `projectName` must be one of them or omitted. The existing exact-match resolution and the ready gate stay the enforcement. Empty list produces an explicit «no projects: omit projectName» line.

7. **Language rule in both prompts**: instructions are English; output language follows the idea. `parent` stays `{}` because the parser ignores it.

8. **Callers.** `onTriageSpecify` and `onTriageDecompose` (also used by auto-decompose) pass `prompt: buildTriageUserPrompt(card)` and the new system prompt; the projects argument comes from the already-gated `latestProjects.projects`.

## Risks / Trade-offs

- [Model ignores the sections or returns invalid JSON] → Existing parse failure path keeps the card in `triage` with a named error; no retry added.
- [Long ideas plus long instructions exceed the 64000 character cap] → Surfaced as the host error and the card stays in `triage`; no truncation invented.
- [Prompt wording cannot be fully verified by tests] → Structural tests pin required keywords and shapes; real model behavior is checked manually on the dev harness or in OpenChamber.
- [Duplicated card text in system and user prompts] → Small cost, keeps the spec contract.
