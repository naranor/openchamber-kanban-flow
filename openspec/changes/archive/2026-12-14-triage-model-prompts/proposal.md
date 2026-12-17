## Why

«Specify» sends `card.description` as the model prompt, so a fresh card with an empty description fails with `Prompt must be 1 to 64000 characters`. The system prompts are one-liners that only name the JSON shape; the model is not told how to turn an idea into a task or how to split a task into dependent children, and «Decompose» cannot assign `projectName` because it never sees project names.

## What Changes

**Specify prompt**
- From: system prompt = JSON shape + card fields; user prompt = `card.description` (may be empty).
- To: dedicated Specify instructions (idea → title + description with Goal, Scope, Out of scope, Acceptance criteria; no invention; answer in the idea's language) and a non-empty user prompt built from title and description.
- Reason: fix the empty-prompt rejection and teach the transformation.
- Impact: non-breaking; JSON output shape and parser unchanged.

**Decompose prompt**
- From: system prompt = two JSON shapes + card fields; user prompt = `card.description`.
- To: dedicated Decompose instructions (small independent verifiable children, parent/child link semantics, dependency ordering, fallback to `kind: "specify"` for atomic tasks) with the ready project names listed; non-empty user prompt.
- Reason: make decomposition useful and let `projectName` resolve.
- Impact: non-breaking; JSON output shape and parser unchanged.

## Capabilities

### New Capabilities

### Modified Capabilities
- `triage-orchestration`: the prompt requirements change. Specify and Decompose use dedicated instruction prompts; the user prompt is always non-empty; Decompose lists ready project names; response language follows the card.

## Impact

- `src/domain/triageGuest.ts`: new pure prompt builders returning system and user prompt text.
- `src/ui/boardReady.ts`: `onTriageSpecify`, `onTriageDecompose`, auto-decompose use the builders.
- `tests/`: triage guest and orchestration tests.
- Rebuilt bundles `panel/main.js`, `panel/page.js`.
- No service, wire, or storage change.
