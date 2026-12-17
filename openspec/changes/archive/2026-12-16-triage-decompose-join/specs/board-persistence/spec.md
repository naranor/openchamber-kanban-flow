## ADDED Requirements

### Requirement: Triage agent fields round-trip on the task

`TaskCard` MAY include `triageAgentError?: string` and `triageAgentPending?: true`. Both MUST be omitted when unset. Serialize and deserialize MUST preserve a non-blank `triageAgentError` verbatim and MUST preserve `triageAgentPending: true`. Deserialize MUST reject `triageAgentError` when it is present and not a non-blank string, and MUST reject `triageAgentPending` when it is present and not `true`, with `Invalid task record: malformed fields`. Commands other than the triage claim, triage attach, triage failure, and the specify/decompose chain MUST preserve either key when set and MUST omit it when absent.

#### Scenario: Error and pending round-trip

- **WHEN** serialize/deserialize runs on a task with `triageAgentError: 'start failed'` and `triageAgentPending: true`
- **THEN** both keys are preserved

#### Scenario: Blank error and false pending reject

- **WHEN** deserialize runs on a task with `triageAgentError: ''` or `triageAgentPending: false`
- **THEN** it throws `Invalid task record: malformed fields`

#### Scenario: Omitted keys stay omitted

- **WHEN** serialize/deserialize runs on a task that omits both keys
- **THEN** the loaded task omits `triageAgentError` and `triageAgentPending`
