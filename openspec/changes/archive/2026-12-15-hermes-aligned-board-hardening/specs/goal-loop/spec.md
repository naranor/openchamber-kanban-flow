## MODIFIED Requirements

### Requirement: Judge generate contract

The guest MUST call only `generateText` / `host.generate` (no service LLM). Goal-judge generate prompts MUST distinguish outcomes `unreachable` and `needs_input` in the instructions, MUST NOT include goal move limit/count lines in the user prompt, and MUST NOT send a duplicate continue-prompt body when a continue is issued (one continue message path only). Successful parse MUST yield `verdict` in `match|continue|unreachable` and non-blank `reason`. On turn detection the guest MUST apply `recordGoalJudgePending` before awaiting generate; parse/`HostRequestError` MUST leave that pending (no complete, block, or send). Product `generateText` calls MUST omit `maxOutputTokens`.

#### Scenario: Generate failure leaves pre-recorded pending

- **WHEN** turn detection recorded pending and then `generateText` throws `HostRequestError`
- **THEN** the card stays `running` with `goalJudgeStatus: 'pending'` and no `sessions.send` occurs

#### Scenario: Judge prompt omits move limit lines

- **WHEN** a goal judge generate request is built
- **THEN** the user prompt does not contain goal move limit or move count lines

#### Scenario: Judge prompt names unreachable and needs_input

- **WHEN** a goal judge generate request is built
- **THEN** the instructions distinguish `unreachable` from `needs_input`