## ADDED Requirements

### Requirement: Edit PR completion contract via updateCard

Human `updateCard` MUST support optional `prCompletionContract: string | null` with the shape and clear/bind rules of capability `pr-completion-contract`. `CardUpdatedField` MUST include `prCompletionContract` when that field changes. Updates MUST preserve `tenant`, `skills`, `model`, `modelProvider`, and `goal*` keys unless those keys are explicitly edited by existing rules. `updateCard` MUST NOT accept guest-supplied `prBoundUrl`. Detail save on panel and page MUST post living `title`, `description`, and `priorityText` plus `prCompletionContract` when the contract control was touched. Guest `boardReady` / apply path MUST spread `prCompletionContract` into the apply input only when the key is present on the edit payload; key-absent MUST leave both PR fields unchanged.

#### Scenario: Setting contract records changed field

- **WHEN** `updateCard` sets a valid `prCompletionContract` on a card that had none
- **THEN** the card stores that contract and changed fields include `prCompletionContract`

#### Scenario: Lineage preserved on contract edit

- **WHEN** a card has tenant, skills, model, and goal fields and only the PR contract is updated
- **THEN** those lineage fields remain unchanged

#### Scenario: Key-absent leaves PR fields

- **WHEN** `updateCard` is posted without a `prCompletionContract` key for a card that already has a contract
- **THEN** the stored contract and bind remain unchanged
