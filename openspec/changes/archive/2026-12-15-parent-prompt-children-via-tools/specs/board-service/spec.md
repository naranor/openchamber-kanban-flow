## ADDED Requirements

### Requirement: Card show JSON lists direct children without report bodies

`GET /v1/cards/:id?boardSlug=<slug>` MUST include `children` as an array of `{ id, title, columnId }` for every direct child from `childCardsOf` in that order when the card has at least one direct child, and MUST omit the `children` key when there are none. Each entry MUST NOT include `workReport`, `completionSummary`, `reviewSummary`, `comments`, `runAttempts`, or handoff fields. Fetching a child card by its own id MUST continue to return that child's `workReport`, `completionSummary`, `comments`, and other living show fields when set. Parent entries rules are unchanged.

#### Scenario: Parent show returns lightweight children index

- **WHEN** card `p` has direct children `c1` and `c2` and `GET /v1/cards/p?boardSlug=ops` runs
- **THEN** the body has `children` with two objects `{ id, title, columnId }` for `c1` and `c2` in `childCardsOf` order and neither object has a `workReport` or `completionSummary` key

#### Scenario: Leaf card omits children key

- **WHEN** `GET /v1/cards/:id` runs for a card with no direct children
- **THEN** the JSON body has no `children` key
