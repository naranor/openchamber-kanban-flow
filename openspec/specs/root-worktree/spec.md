# root-worktree Specification

## Purpose
TBD - created by archiving change fix-autonomous-execution-loop. Update Purpose after archive.

## Requirements

### Requirement: Root working copy identity

A separate Git worktree MUST be created only when the orchestrator explicitly requests it on card creation. The service MUST persist only the confirmed project and directory returned for that request.

#### Scenario: Omitted create-time request

- **WHEN** a card is created without a worktree request
- **THEN** no separate working copy is provisioned and descendants stay unbound unless a later requested ancestor supplies a binding

### Requirement: Reuse a bound ancestor working copy

Descendants MUST reuse the binding of a requested ancestor. Independent requested cards MUST keep distinct copies. Graph edits MUST NOT silently redirect an active attempt.

#### Scenario: Diamond graph

- **WHEN** a worker reaches the same bound ancestor through two parents
- **THEN** it uses that ancestor's existing working copy without allocating another directory

### Requirement: First-parent routing when parent worktrees differ

The ordinary graph MUST keep a child under one first-level tree. If a card nevertheless has parents whose confirmed worktrees differ, that is not a start refusal. The worker MUST use the worktree of the first parent in `parentIds` order and MUST be given the directories of the other parents' worktrees so it can inspect them.

#### Scenario: Parents with different worktrees

- **WHEN** a card's parents resolve to different confirmed worktrees
- **THEN** the worker starts in the first parent's worktree and receives the other worktree paths, and the start is not refused as a conflict

### Requirement: Verified routing for every worker start

Manual and dispatcher starts MUST validate any required binding before launch, pass the confirmed directory to a host start path supporting directory selection, and check the returned directory before accepting attachment. A missing, stale or unconfirmed required binding MUST yield a visible failure. The service MUST NOT synthesize a filesystem path, assume the project directory is the worktree, or grant itself new host capabilities.

#### Scenario: Host selects the wrong working copy

- **WHEN** the host reports a different directory or cannot confirm the requested directory
- **THEN** the service rejects attachment, requests termination of the mismatched session, records the failure and does not retry in a different directory

#### Scenario: Resume after restart

- **WHEN** a previously blocked child resumes after the service restarts
- **THEN** the service revalidates and uses the persisted binding of the first parent, preserving earlier work and the other known worktree paths
