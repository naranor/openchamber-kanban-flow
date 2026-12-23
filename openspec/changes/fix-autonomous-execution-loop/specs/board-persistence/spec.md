## ADDED Requirements

### Requirement: Optional execution state in the catalog

Catalog storage MUST round-trip stable block occurrence and repair identities, committed repair receipts, claim disposition, outstanding resource owners and waits, verified root worktree bindings, machine diagnostics, and background run identities and evidence. Missing optional data MUST remain absent when reading old documents. Loading alone MUST NOT provision worktrees, assign locks, migrate card graphs, change attempts or synthesize recovery work.

#### Scenario: Old document

- **WHEN** a document with existing parent links and decomposition markers but no execution metadata is read and serialized
- **THEN** its cards, links, historical results and events survive without invented locks, bindings or operations

#### Scenario: Restart while waiting

- **WHEN** the catalog is reopened with a lock owner, a waiting competitor and a committed repair
- **THEN** ownership and the wait are restored before claims and the receipt still identifies the exact original result

### Requirement: Consistent execution references

Validate typed fields and references before accepting a document or committing a mutation. Invalid resource ownership, missing wait targets, impossible attempt associations, conflicting operation identities and malformed required references MUST produce explicit errors, not silent removal of state. A rejected write MUST preserve the previous document.

#### Scenario: Invalid reference

- **WHEN** a proposed persisted wait names a nonexistent owner
- **THEN** validation fails and the prior catalog remains intact

### Requirement: Recovery identities survive journal maintenance

Persist state changes and their ordered events in the same catalog transaction. Sequence numbers MUST remain contiguous. Pruning or renumbering unrelated journal entries MUST NOT reassign a receipt, change the identity of a block or trigger an old origin notification. A destructive operation that would orphan an active lock or working-copy binding MUST NOT silently discard ownership.

#### Scenario: History is pruned

- **WHEN** deleting an unrelated card renumbers the journal
- **THEN** a previously delivered block stays delivered and a repeated repair still resolves to its prior result
