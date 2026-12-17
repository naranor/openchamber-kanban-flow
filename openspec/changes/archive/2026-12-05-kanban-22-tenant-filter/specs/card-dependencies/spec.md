## ADDED Requirements

### Requirement: Create-time parentIds without tenant recompute on link

`createCard` MAY store initial `parentIds` under living link invariants (see `card-creation`). `linkCardParent` and `unlinkCardParent` MUST preserve `card.tenant` when present and MUST NOT recompute or inherit tenant from parents. Canonical task key order in dependency and persistence docs MUST insert `tenant` immediately after `attachments`.

#### Scenario: Link does not change tenant

- **WHEN** child `c` has `tenant: 'acme'` and `linkCardParent` adds open parent `p`
- **THEN** `c.tenant` remains `acme` and `parentIds` gains `p`

#### Scenario: Unlink does not change tenant

- **WHEN** child `c` has `tenant: 'acme'` and `unlinkCardParent` removes a parent
- **THEN** `c.tenant` remains `acme`
