## Design Summary

Autonomous mode today requires the owner to type five board fields by hand. Empty fields stay off. The owner locked an explicit **autonomy profile**: one action writes four approved values and leaves `defaultProjectId` alone. Until a project id is set, steps that need a model stay owner-driven (existing unset-project behavior). This change does not fill fields on `createEmptyBoard` and does not put sample digits into the README autonomous section.

## Alternatives Considered

### Alternative A: Explicit autonomy profile (chosen)

- **Approach**: Named domain constant for the owner-approved payload. Command `applyAutonomyProfile` patches `maxConcurrentRunning`, `waitingInputPollSeconds`, `dispatchFailureLimit`, and `reviewPolicy`. It does not write `defaultProjectId`. Service apply and a board-settings control call that command. README names the action and the four fields without digits.
- **Pros**: Opt-in, reversible via normal settings clear, matches “empty = off”, numbers live in one approved constant, service and UI share one path.
- **Cons**: One new apply type and a small UI control.
- **Why not chosen**: This is the agreed approach.

### Alternative B: Defaults inside `createEmptyBoard`

- **Approach**: Every new board is created with the four values already set.
- **Pros**: Zero owner clicks for autonomy-ready boards.
- **Cons**: Breaks the living contract that unset means off for all new boards, including non-autonomous ones.
- **Why not chosen**: Owner rejected create-time fill (chose profile form).

### Alternative C: Docs / copyable preset only

- **Approach**: Document the numbers; owner pastes them into the settings dialog. No product write path.
- **Pros**: No new command.
- **Cons**: Easy to mistype; no single apply; service cannot enable autonomy without UI typing.
- **Why not chosen**: Owner chose an explicit profile write, not docs-only.

## Agreed Approach

Alternative A. Owner-approved profile payload:

| Field | Value |
| --- | --- |
| `maxConcurrentRunning` | `5` |
| `waitingInputPollSeconds` | `10` |
| `dispatchFailureLimit` | `3` |
| `reviewPolicy` | `agent-review` |
| `defaultProjectId` | not written |

`reviewPolicy` product enum is `agent-review` (owner said “agent-judge” in Q&A; same intent). Poll choice was `10000` ms → `waitingInputPollSeconds: 10`.

Applying the profile leaves an unset `defaultProjectId` unset. Existing rules then keep board-default project off, so model-backed starts that need a project stay manual until the owner sets one.

## Key Decisions

- Form: explicit profile apply, not create-board defaults, not docs-only.
- Profile constant is the only place those four numbers/strings are defined for product use; tests assert against it.
- New board command + service apply type; UI button in the existing board-settings dispatcher section.
- Does not touch `defaultProjectId`, `maxConcurrentRunningPerProject`, agent-ask fields, or other dispatcher knobs.
- README autonomous section still has no digit; it documents the apply action and that project stays owner-set.
- Living `autonomy-chain` “no digit in README” requirement stays; add a capability delta for the profile.
- Apply on branch `autonomy-mode-defaults` in this checkout. No git worktree.

## Open Questions

- None. Owner locked form and all five field decisions in Q&A.
