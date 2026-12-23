## 1. Service manual triage run

- [ ] 1.1 Add failing service tests for `POST /v1/triage/run`: specify/decompose start, unset cap still starts, already running reject, non-triage reject, missing project reject
- [ ] 1.2 Implement `POST /v1/triage/run` with two-phase pending/start/attach and mode prompts; service never calls a model
- [ ] 1.3 Keep automatic claim gated by `maxConcurrentRunning`; manual route is not

## 2. Guest buttons and unblock UI

- [ ] 2.1 Change panel/page handlers so Specify/Decompose post `/v1/triage/run` and do not call `generateText`
- [ ] 2.2 Remove triage generate busy lock: no `holdsDrafts`, Escape/Close/card press stay free, session survives UI close
- [ ] 2.3 Show start and `triageAgentError` in `section.card-triage`; disable only that card’s triage buttons while pending or attached

## 3. Verification

- [ ] 3.1 Update guest, detail, live-board, and dispatcher tests that still expect guest generate or triageBusy abandon
- [ ] 3.2 Run `bun test` and `bun run check`; rebuild `panel/*.js` and `service/main.js`
