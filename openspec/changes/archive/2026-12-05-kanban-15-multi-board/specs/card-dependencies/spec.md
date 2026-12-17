## ADDED Requirements

### Requirement: Dependency UI and commands stay inside selected board

Parent/child pickers, link, and unlink MUST list and resolve cards only from the selected board’s `tasks`. `linkCardParent` / `unlinkCardParent` MUST send required top-level `boardSlug`. A `parentId` that exists only on another board MUST fail as a missing parent with no write and no emit.

#### Scenario: Picker lists only selected board cards

- **WHEN** board `ops` is selected and board `default` has other cards
- **THEN** the dependency picker offers only `ops` cards

#### Scenario: Foreign parent id rejected

- **WHEN** link runs on `ops` with a parent id that exists only on `default`
- **THEN** the command fails without writing either board
