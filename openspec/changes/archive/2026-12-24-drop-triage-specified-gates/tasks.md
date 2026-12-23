## 1. Unblock and resolve always Triage

- [x] 1.1 Add failing domain tests: specified, unmarked, review-blocked, and open-child unblocks all land in `triage`; resolve lands in `triage`.
- [x] 1.2 Change `unblockCard` so every success destination is `triage` and stop reading `triageSpecified`.
- [x] 1.3 Update service and e2e tests that expected unblock or resolve to resume Ready or Review.

## 2. Ready and To Do by Ready criteria

- [x] 2.1 Add failing tests: a `ready` card with an unfinished direct child or `resourceWait` moves to `todo`; a `todo` card that meets both criteria moves to `ready`; missing project leaves a Ready leaf in `ready`.
- [x] 2.2 Apply that placement after commands that change children or `resourceWait`. Ignore `triageSpecified`.
- [x] 2.3 After specify leave, decompose, and repair, place each involved card by the same criteria.
- [x] 2.4 Drop the marker check on Triage leave. Keep the not-in-triage refusal and the public move refusal.
- [x] 2.5 Repair leaves Triage without stamping `triageSpecified` only so leave can run.

## 3. Checks

- [x] 3.1 Confirm the dispatcher still refuses to start a Ready card with no project, a future schedule, or no free slot, and does not move that card to To Do for those reasons.
- [x] 3.2 Run `bun test` and `bun run check`.
