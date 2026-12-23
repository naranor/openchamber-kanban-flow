## 1. Domain and event log

- [ ] 1.1 Accept optional `questionText` on `blockAwaitingInput` only for kind `question`, keep it off the card, and put it on `card.awaiting_input`
- [ ] 1.2 Parse and serialize optional `questionText` on `card.awaiting_input`; reject a blank value or a non-question kind as malformed

## 2. Session event and origin turn

- [ ] 2.1 Build `questionText` from `question-asked` content and pass it into `blockAwaitingInput`, including the failed auto-answer path
- [ ] 2.2 Append `Question: <questionText>` to the origin prompt when the awaiting-input event carries that field

## 3. Verification

- [ ] 3.1 Cover form, page, missing content, permission, reload, and the unchanged two-line prompt
- [ ] 3.2 Run `bun test` and `bun run check`; rebuild `service/main.js`
