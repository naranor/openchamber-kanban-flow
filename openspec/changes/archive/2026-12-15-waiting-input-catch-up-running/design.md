## Context

The poller (`src/service/waitingInputPoller.ts`) lists awaiting-input Blocked cards per board and resumes them when `sessions.status` is `busy`. A Running card whose session is `waiting` is never examined, so a missed ask event leaves it in Running.

## Decisions

1. **Third marker value `unknown`.** Status gives no kind. A new value keeps the marker honest instead of guessing `question`. Everything that treats the marker generically (store, resume, UI activity) needs no change; only the allowed-values list, the summary text and the timeline label do.
2. **Targets carry the card column.** `WaitingInputTarget` gets `column: 'blocked' | 'running'`. The app lists Running non-goal cards with a session id and Blocked cards with a marker, both only on boards with `waitingInputPollSeconds`. Poller rule: `blocked` + `busy` resumes; `running` + `waiting` blocks; everything else is a no-op.
3. **New app function `blockWaitingSession(ref)`** mirrors `resumeWaitingInput`: inside `enqueue`, re-read, re-check column `running`, `goal !== true`, session id; apply `blockAwaitingInput` with kind `unknown`; one write, one emit, dispatcher wake for the freed slot. Returns `true` only when applied.
4. **Race with the ask event.** If the event wins, the card is Blocked with the exact kind and the poller sees it as blocked. If the poller wins, the event finds a Blocked card and is ignored by the existing lookup (ask scope matches Running only). The kind may then stay `unknown`; accepted.

## Risks / Trade-offs

- A Running card whose session is genuinely `waiting` but the user stopped nothing: blocked correctly, as the host says only the user can move it on.
- More status calls per tick (one per Running card on polling boards). No new limit is introduced; the interval is the user's existing setting.
