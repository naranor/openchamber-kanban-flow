## ADDED Requirements

### Requirement: Swarm gates ignore the decompose-parent exception

Swarm root, workers, verifier, and assembler cards created by `applySwarmTemplate` MUST omit `triageDecomposedChildIds`. `blockingOpenParentsOf` MUST therefore still treat an open worker as a blocking parent of the verifier and an open verifier as a blocking parent of the assembler. The Assembler section of `buildSessionStartPrompt` MUST be added only for a card that has `triageDecomposedChildIds`. A swarm assembler card MUST keep the ordinary session prompt and MUST NOT receive that section solely because its title or role is assembler.

#### Scenario: Verifier stays blocked while a worker is open

- **WHEN** a swarm verifier is `todo` with `parentIds` equal to two workers and one worker is still `ready`
- **THEN** the verifier is not a claim candidate and is not moved to `ready`

#### Scenario: Swarm assembler prompt has no decompose assembler section

- **WHEN** `buildSessionStartPrompt` runs for a swarm assembler card that omits `triageDecomposedChildIds`
- **THEN** the prompt does not contain a line `Assembler:`
