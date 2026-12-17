# Apply: kanban-26-pr-completion-contract

- Branch: `kanban-26-pr-completion-contract`
- Worktree: none (in-repo branch)
- Baseline: living suite green on specs commit `86ff2bf` before Phase C code; early Phase C domain/store already present in the working tree

## Red → green log

| Step | Command / focus | Result |
| --- | --- | --- |
| 0.1 | Pre-flight on feature branch; `apply.md` stub | ok |
| 1.1–1.2 | `bun test tests/prCompletionContractDomain.test.ts` | green (domain fields + `recordPrCompletionRejected`) |
| 2.1–2.2 | `bun test tests/prCompletionContractStore.test.ts` | green (PR fields + rejection event serde) |
| Living regressions | CARD_UPDATED_FIELDS / BoardCommand count 35 | fixed expectations → green |
| 3.1–3.2 | `bun test tests/prCompletionContractService.test.ts` | wrote red-first coverage then green with required port + gate |
| Service helpers | inject `prCompletionChecks` into living service test factories + harness | typecheck green |
| 4.1–4.2 | `bun test tests/prCompletionContractGuest.test.ts` | green (UI testid, bind, timeline, plugin show/complete) |
| Layout living | assignee/comment detail child order | include `.pr-completion-contract` → green |
| 5.1–5.2 | `bun test`; `bun run format`; `bun run typecheck`; `bun run lint` | green |
| 6.1 | `bun run check` | green |

## Downstream notes

- Next slice: `kanban-27-hotspot-comments`.
- Production ships `createUnavailablePrCompletionChecksPort()` only. Recommend wiring a real host PR-checks adapter when OpenChamber exposes a read API — do not invent a GitHub client here.
