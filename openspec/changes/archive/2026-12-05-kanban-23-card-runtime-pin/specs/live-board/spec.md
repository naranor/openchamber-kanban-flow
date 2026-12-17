## ADDED Requirements

### Requirement: Pin edits do not retarget live sessions

Saving runtime pin fields MUST append at most `card.updated` (when fields change) and MUST NOT call host session APIs or change `assigneeSessionId` / column because of the pin edit alone. Live session projection for `running` cards MUST remain governed by living live-board rules.

#### Scenario: Pin update on running card

- **WHEN** a `running` card with `assigneeSessionId: 'ses-1'` receives a pin-only `updateCard`
- **THEN** `assigneeSessionId` stays `ses-1`, column stays `running`, and no session start/open/stop is invoked
