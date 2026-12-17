## MODIFIED Requirements

### Requirement: Running detail shows live session projection

When `section.card-session` is open for a card with `columnId === 'running'`, it MUST show the same live session projection as the column tile (`activity`, optional `outcome`, loading, unavailable) from the `live-board` registry. The guest session projection MUST NOT complete, block, or otherwise mutate the card from a terminal `outcome`; the service may move the card on terminal turn events per `session-turn-review`, and the detail then follows the reloaded board. Non-`running` cards with `assigneeSessionId` MUST keep the existing static prior-session presentation.

#### Scenario: Running detail follows host outcome without board mutate

- **WHEN** detail is open on a `running` card and the host reports `outcome: 'completed'`
- **THEN** the session section shows that outcome and the guest applies no command that changes the card column

#### Scenario: Detail follows a service move after reload

- **WHEN** detail is open on a `running` card and the service moves it to `review` and emits `board-changed`
- **THEN** after the reload the detail shows the card in Review with the static prior-session presentation
