## 1. Prompt builders (domain)

- [x] 1.1 Add `buildTriageUserPrompt(card)` to `src/domain/triageGuest.ts` (Title and Description lines, never empty)
- [x] 1.2 Rewrite `buildSpecifySystemPrompt(card)` with the Specify instructions (sections, no invention, assumptions, language, raw JSON) plus the card block
- [x] 1.3 Rewrite `buildDecomposeSystemPrompt(card, projects)` with the Decompose instructions (parent/child definition, atomic fallback, child fields, `parentCardId` and sibling `parentTempId` links, project list, language, raw JSON shapes) plus the card block
- [x] 1.4 Unit tests for the three builders in `tests/triageGuest.test.ts`

## 2. Guest wiring

- [x] 2.1 Use `buildTriageUserPrompt(card)` as `prompt` and the new system prompts in `onTriageSpecify` and `onTriageDecompose` in `src/ui/boardReady.ts` (auto-decompose goes through `onTriageDecompose`)
- [x] 2.2 Guest test through `mountBoard`: Specify and Decompose on a card with empty description send a non-empty prompt and the new system prompt

## 3. Verify and build

- [x] 3.1 `bun run check` is green
- [x] 3.2 Rebuild bundles with `bun run build` so `panel/main.js` and `panel/page.js` carry the new prompts
- [ ] 3.3 Manual check in OpenChamber: Specify on a title-only card reaches `To Do` with the four sections; Decompose on a multi-step task creates linked children
