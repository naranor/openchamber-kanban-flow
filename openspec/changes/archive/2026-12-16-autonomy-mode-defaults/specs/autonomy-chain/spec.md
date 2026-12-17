## MODIFIED Requirements

### Requirement: Owner-set autonomous settings

`README.md` MUST document the five owner-set autonomous fields and MUST NOT put a digit in that section. The same section MUST name the `Apply autonomy profile` action, state that it sets the four non-project autonomous fields from the owner-approved profile, and state that it leaves `defaultProjectId` for the owner so model-backed steps that need a project stay owner-driven until that field is set.

#### Scenario: README lists the five settings and no number

- **WHEN** a reader opens the autonomous-mode section of `README.md`
- **THEN** the section names `maxConcurrentRunning`, `defaultProjectId`, `reviewPolicy`, `waitingInputPollSeconds`, and `dispatchFailureLimit`, states that unset means no starts, no default project, `human` review, no tick, and no park-by-count, and contains no digit

#### Scenario: README names the autonomy profile action

- **WHEN** a reader opens the autonomous-mode section of `README.md`
- **THEN** the section names `Apply autonomy profile`, states that the action does not set `defaultProjectId`, and still contains no digit
