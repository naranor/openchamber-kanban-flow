## ADDED Requirements

### Requirement: Swarm wizard shows step progress

While the swarm template dialog is open, the UI MUST show which step is active as step N of 3 (Root, Workers, Verify). The indicator MUST update on Next and Back.

#### Scenario: Step indicator on root

- **WHEN** the swarm dialog opens on the root step
- **THEN** the UI indicates step 1 of 3

---

### Requirement: Swarm validates before Next

Next MUST NOT advance from a step while that step’s required fields are empty. Required fields are: root title on the root step; each worker title and project on the workers step; verifier title, verifier project, assembler title, and assembler project on the verify step. Apply MUST still validate the full draft. A short visible note MUST explain that verifier checks worker output and assembler merges results (one sentence, no new domain behavior).

#### Scenario: Empty root blocks Next

- **WHEN** root title is empty and the user activates Next
- **THEN** the dialog stays on the root step and shows a validation error

#### Scenario: Role note visible

- **WHEN** the verify step is shown
- **THEN** a short note describes verifier and assembler roles

---

### Requirement: Swarm toggle uses SDK button language

The control that opens the swarm template dialog MUST use `oc-sdk oc-sdk-btn` (or `mountButton`) per surface-form-chrome.

#### Scenario: Swarm toggle is an SDK button

- **WHEN** the swarm template toggle is painted
- **THEN** it carries `oc-sdk-btn` or was created via `mountButton`
