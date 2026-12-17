## MODIFIED Requirements

### Requirement: Last-reply route and manifest

The service MUST expose authenticated `POST /v1/session/last-reply` with body `{ boardSlug, cardId }` returning `{ reply: string | null }`, requiring the card to be `running` with `assigneeSessionId`. Manifest MUST set `sessionControl: { content: true, answers: true }`. `sessions.lastReply` and `sessions.send` MUST exist only under `src/service/**`.

#### Scenario: Last reply for running goal card

- **WHEN** `POST /v1/session/last-reply` is called for a `running` card with a session
- **THEN** the response body includes `reply` from service `sessions.lastReply`
