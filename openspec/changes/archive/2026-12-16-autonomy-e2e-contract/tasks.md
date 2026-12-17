## 1. Contract

- [x] 1.1 Add `openspec/changes/autonomy-e2e-contract/specs/autonomy-chain/spec.md` for the closed-UI chain, the failure cases, and the owner-set settings

## 2. Acceptance test

- [x] 2.1 Add `tests/autonomyE2e.test.ts` happy path: graph, decompose, start, review, join, one origin turn, quiet restart
- [x] 2.2 Cover turn failure, thrown start, worker unblock refusal, and orchestrator resolve in that file, plus unset `maxConcurrentRunning` starting nothing
- [x] 2.3 Stamp `withAutoApprove` after the full event log so a restarted service does not send the done turn again

## 3. Documentation

- [x] 3.1 Add the autonomous-mode section to `README.md` with the five owner-set fields and no digit
- [x] 3.2 Assert that section from `tests/autonomyE2e.test.ts`

## 4. Check

- [x] 4.1 Run `bun test tests/autonomyE2e.test.ts` and `bun run check`
