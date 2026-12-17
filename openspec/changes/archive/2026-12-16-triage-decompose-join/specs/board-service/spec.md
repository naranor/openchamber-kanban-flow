## ADDED Requirements

### Requirement: Triage agent session is not a model call

The service and plugin MUST NOT call a model and MUST NOT import `src/host/generate.ts` for triage dispatch. Triage work MUST start only through the dispatcher `sessions.start` path. Manual guest Specify and Decompose MAY still call `host.generate` from `src/ui` and `src/host/generate.ts`.

#### Scenario: Service bundle does not generate for triage

- **WHEN** the built `service/main.js` and `plugin/index.js` are scanned
- **THEN** neither file imports `src/host/generate.ts` or calls a model API

### Requirement: Triage column session events retry instead of review

`findSessionCards` for a terminal session event MUST also match a card in `triage` whose `assigneeSessionId` equals the event session id. For that card, `turn-finished` and `turn-failed` MUST NOT apply `requestReview`. They MUST omit `assigneeSessionId` and `triageAgentPending`, MUST leave `columnId` as `triage`, MUST set `triageAgentError`, and MUST enqueue a claim pass. The error text for `turn-finished` MUST be `Triage agent ended without decompose`. The error text for `turn-failed` MUST be the living turn-failed reason. `question-asked` and `permission-asked` on that triage card MUST still use the living await-input path only when the card is `running`; on a `triage` card they MUST be ignored without a column change.

#### Scenario: Turn finished on a triage card stores the error

- **WHEN** `turn-finished` arrives for a session id attached to a card in `triage` that has no `triageDecomposedChildIds`
- **THEN** the card stays in `triage`, `assigneeSessionId` is omitted, `triageAgentError` is `Triage agent ended without decompose`, and a claim pass is enqueued

#### Scenario: Turn finished does not request review

- **WHEN** the same triage turn-finished event is planned
- **THEN** the card column is not `review`

### Requirement: Successful triage composite clears the agent session

When `specifyTriageCard` or `decomposeTriageCard` mutates a card that had `assigneeSessionId`, the resulting card MUST omit `assigneeSessionId`, `triageAgentPending`, and `triageAgentError`. After the document write the service MUST best-effort `sessions.stop` that previous id and MUST NOT fail the apply when stop fails. The idempotent decompose no-op (`notice: triage_children_already_created`) MUST NOT stop a session and MUST NOT write.

#### Scenario: Decompose clears the triage session

- **WHEN** `decomposeTriageCard` kind decompose succeeds for a triage card that has `assigneeSessionId`
- **THEN** the parent omits `assigneeSessionId` and `triageAgentError`, and the service best-effort stops that session id

#### Scenario: Replay does not create children or stop a session

- **WHEN** `decomposeTriageCard` kind decompose runs for a card that already has `triageDecomposedChildIds`
- **THEN** the response notice is `triage_children_already_created`, the child set is unchanged, and `sessions.stop` is not called
