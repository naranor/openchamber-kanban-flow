## ADDED Requirements

### Requirement: Root working copy identity

For work requiring a Git worktree the service MUST use a confirmed project and working directory bound to the root task. Descendants MUST resolve the same binding through all parent paths. Repeated paths to one root MUST resolve to one identity. Independent roots MUST NOT share a working copy. Graph edits MUST NOT silently redirect an active attempt. Non-repository work MUST NOT trigger worktree provisioning.

#### Scenario: Diamond graph

- **WHEN** a worker reaches the same bound root through two parents
- **THEN** it uses the root's existing working copy without allocating another directory

#### Scenario: Multiple incompatible roots

- **WHEN** a card reaches roots bound to different working copies and no explicit resolution exists
- **THEN** the service reports the ambiguity before starting the worker rather than selecting a parent by array order

### Requirement: Verified routing for every worker start

Manual and dispatcher starts MUST validate required bindings before launch, pass the confirmed directory to a host start path supporting directory selection, and check the returned directory before accepting attachment. Missing, stale, conflicting or unconfirmed required bindings MUST yield a visible failure. The service MUST NOT synthesize a filesystem path, assume the project directory is the worktree, or grant itself new host capabilities.

#### Scenario: Host selects the wrong working copy

- **WHEN** the host reports a different directory or cannot confirm the requested directory
- **THEN** the service rejects attachment, requests termination of the mismatched session, records the failure and does not retry in a different directory

#### Scenario: Resume after restart

- **WHEN** a previously blocked child resumes after the service restarts
- **THEN** the service revalidates and uses the persisted root binding, preserving earlier work
