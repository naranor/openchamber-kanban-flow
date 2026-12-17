## MODIFIED Requirements

### Requirement: Running column tiles show live session status

When a card has `columnId === 'running'` and non-blank `assigneeSessionId` / `assigneeProjectId`, its `div.board-card` tile MUST show the live session projection supplied by the `live-board` session registry (loading, unavailable, activity, and outcome when present). Session projection MUST NOT invent idle or completed values. The guest session projection MUST NOT change the card’s column and MUST NOT apply any board command; the service moves a `running` card on terminal turn events per `session-turn-review` (goal cards excluded), and the board reloads that move through `kanban-flow.board-changed`.

#### Scenario: Running tile reflects host activity

- **WHEN** a running card’s matched session reports `activity: 'running'` and later `activity: 'idle'` with `outcome: null`
- **THEN** the column tile updates to those activity labels, shows no outcome label while `outcome` is null, and adds no interactive controls on the tile beyond the living card button role

#### Scenario: Style scan allows listSessions only in sessions adapter

- **WHEN** style-ban tests scan `src/` for `listSessions` and `onSessions`
- **THEN** matches are allowed only in `src/host/sessions.ts` and forbidden in every other `src/**` path

#### Scenario: Guest projection alone never moves the card

- **WHEN** the guest receives `activity: 'idle'` with `outcome: 'completed'` for a running card’s session and no `board-changed` has arrived
- **THEN** the guest applies no board command and the card stays in its column

### Requirement: Manifest sessionControl and service sessions.start purity

`package.json` MUST declare `contributes.sessionControl: { content: true }` and `contributes.sessionEvents: { events: ['turn-finished', 'turn-failed'], content: true }` while keeping `capabilities` as `['sessions', 'prompt', 'model']`. Guest HostClient session APIs (`startSession`, `openSession`, `listSessions`, `onSessions`) MUST remain only in `src/host/sessions.ts`. Service-host `sessions.start` MAY appear only under `src/service/**`. `host.generate` purity and the ban on `listProjects`/`listWorktrees` remain unchanged.

#### Scenario: Source purity allows service sessions.start

- **WHEN** `src/` is scanned for session start call sites
- **THEN** guest `startSession` matches only `src/host/sessions.ts` and service `sessions.start` matches only under `src/service/`

#### Scenario: Manifest declares sessionControl with content and sessionEvents

- **WHEN** `package.json` `openchamber.contributes` is read
- **THEN** `sessionControl` equals `{ content: true }`, `sessionEvents` equals `{ events: ['turn-finished','turn-failed'], content: true }`, and `capabilities` equals `['sessions','prompt','model']`
