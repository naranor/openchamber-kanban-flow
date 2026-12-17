## ADDED Requirements

### Requirement: Swarm drafts survive unrelated paint

Swarm step index and field drafts MUST live in renderer state. An unrelated paint while the swarm dialog is open on the same board MUST keep the visible step and the entered values. `removeBoardBody` MUST NOT blank those drafts. Apply payload, project gate, and step count MUST stay as in the living swarm form requirement. Switching boards MUST still abandon the form without a write.

#### Scenario: Worker title survives paint

- **WHEN** the user has typed a worker title and an unrelated paint runs on the same board
- **THEN** the swarm dialog stays on the workers step and the worker title is unchanged

---

### Requirement: Step change focuses the first control

After Next or Back shows a step, focus MUST move to the first focusable control in that visible step. The move MUST NOT use `scrollIntoView`. Cancel MUST still close without apply from any step.

#### Scenario: Next focuses the workers step

- **WHEN** the user activates Next on the root step
- **THEN** the workers step is visible and focus is on its first focusable control

#### Scenario: Back focuses the previous step

- **WHEN** the user activates Back on the verifier step
- **THEN** the workers step is visible and focus is on its first focusable control
