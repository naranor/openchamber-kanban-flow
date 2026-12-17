## 1. Domain and store

- [x] 1.1 Add `'unknown'` to `AwaitingInputKind` / `AWAITING_INPUT_KINDS`; update summary text and `card.awaiting_input` parse; add timeline label `Waiting for user input (unknown)`
- [x] 1.2 Tests: marker round-trip with `unknown`, `blockAwaitingInput` with `unknown`, timeline label

## 2. Service

- [x] 2.1 Extend `WaitingInputTarget` with `column`; `listWaitingInputTargets` also returns running non-goal cards with a session id on polling boards
- [x] 2.2 Add app function `blockWaitingSession(ref)` (re-check under `enqueue`, one write, one emit, wake)
- [x] 2.3 Poller: `blocked`+`busy` resumes, `running`+`waiting` blocks, else no-op; `main.ts` wires the new dependency
- [x] 2.4 Tests: poller rules, service list/block, goal card, moved card, status failure

## 3. Release

- [x] 3.1 `bun run format`, `bun run check` green; rebuild committed bundles
