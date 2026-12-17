## MODIFIED Requirements

### Requirement: Live session status for running cards without board mutation

After every successful selected-board document load (initial ready and post-`board-changed`), the guest MUST subscribe to host session snapshots for each distinct `assigneeProjectId` that has at least one card with `columnId === 'running'` and non-blank `assigneeSessionId` and `assigneeProjectId`. Subscription MUST use `src/host/sessions.ts` helper that calls `host.listSessions(projectId)` once, then `host.onSessions(projectId, listener)`, with no timer. Match MUST require `session.id === card.assigneeSessionId && card.assigneeProjectId === projectId`. Until the one-shot list settles, the card session strip MUST show an explicit loading state. Missing matched session in a ready snapshot MUST show an explicit unavailable state. `outcome === null` MUST omit any outcome label. Live `activity`/`outcome` MUST paint on the running card’s column tile and, when detail is open for that running card, in `section.card-session`. Non-`running` cards MUST keep static session text per `session-start`. Session status handlers MUST NEVER call `applyAndSave`, `applyBoardCommand`, or any board-mutating path; the guest never moves a card on session end. The service, not the guest, moves a `running` card on terminal turn events per `session-turn-review`, and the guest only shows that move after the usual `kanban-flow.board-changed` reload. Unused project subscriptions MUST be torn down; all subscriptions MUST tear down on host change, renderer clear, and controller dispose.

#### Scenario: Running card shows live activity without completing

- **WHEN** a selected-board card is `running` with session `ses-1` on project `p1` and `onSessions` delivers that session with `activity: 'idle'` and `outcome: 'completed'`
- **THEN** the column tile and open detail show that activity and outcome, and the guest applies no board command and makes no status change

#### Scenario: Session unavailable and loading states

- **WHEN** a running card’s project subscription is awaiting `listSessions`, and later a ready snapshot omits that session id
- **THEN** the session strip first shows loading, then shows unavailable, without inventing idle or completed

#### Scenario: Non-running prior session stays static

- **WHEN** a `ready` card has `assigneeSessionId` set and detail is open
- **THEN** `section.card-session` keeps the static prior-session presentation and does not paint live activity/outcome projections

#### Scenario: Initial ready subscribes before any board-changed

- **WHEN** a surface’s first settled load includes a `running` card with session on project `p1`
- **THEN** the sessions helper calls `listSessions('p1')` once and `onSessions('p1', …)` before any subsequent `board-changed`

#### Scenario: Service move appears through the usual reload

- **WHEN** the service moves a running card to `review` and emits `kanban-flow.board-changed`
- **THEN** the guest reloads the document, shows the card in Review, and tears down the project subscription when no running card remains on that project

### Requirement: Idle activity triggers goal judge path without auto columns

Live session projections MUST continue to paint `activity`/`outcome` without the guest moving columns on session end. For goal cards, an idle transition (and mount catch-up) MUST trigger the guest goal judge path defined in `goal-loop` when reply is non-empty and unread. Match status MUST suppress further judge. Heartbeat MUST NOT trigger judge. Goal cards MUST NOT be moved by the service terminal-turn handler (`session-turn-review`).

#### Scenario: Session completed outcome does not auto-done a goal card

- **WHEN** a goal card’s session reports `outcome: 'completed'`
- **THEN** the guest applies no command, the service terminal-turn handler ignores the goal card, and the card column is unchanged until an explicit board command runs
