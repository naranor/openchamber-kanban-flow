## MODIFIED Requirements

### Requirement: Manifest sessionControl and service sessions.start purity

`package.json` MUST declare `contributes.sessionControl: { content: true, answers: true }` and `contributes.sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'], content: true }` while keeping `capabilities` as `['sessions', 'prompt', 'model']`. Guest HostClient session APIs (`startSession`, `openSession`, `listSessions`, `onSessions`) MUST remain only in `src/host/sessions.ts`. Service-host `sessions.start` MAY appear only under `src/service/**`. `host.generate` purity and the ban on `listProjects`/`listWorktrees` remain unchanged.

#### Scenario: Source purity allows service sessions.start

- **WHEN** `src/` is scanned for session start call sites
- **THEN** guest `startSession` matches only `src/host/sessions.ts` and service `sessions.start` matches only under `src/service/`

#### Scenario: Manifest declares sessionControl with content and sessionEvents

- **WHEN** `package.json` `openchamber.contributes` is read
- **THEN** `sessionControl` equals `{ content: true, answers: true }`, `sessionEvents` equals `{ events: ['turn-finished','turn-failed','permission-asked','question-asked'], content: true }`, and `capabilities` equals `['sessions','prompt','model']`
