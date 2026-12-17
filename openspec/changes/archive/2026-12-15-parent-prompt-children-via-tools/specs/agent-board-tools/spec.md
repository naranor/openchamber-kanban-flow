## ADDED Requirements

### Requirement: kanban_show lists direct children as an index

After the living parents block (and before optional pin/goal/attachment lines that already follow living field order), when show JSON includes a non-empty `children` array, `kanban_show` MUST print a `Children:` section listing each child as `"<title>" (<id>) [<columnId>]` on its own line in array order. The tool content MUST NOT paste child `workReport`, `completionSummary`, or comment bodies into that section. When `children` is absent or empty, the Children section MUST be omitted. Showing a child card MUST still print that child's own `Work report:` / `Completion summary:` / comments per living rules so a parent agent can fetch results one card at a time.

#### Scenario: Show parent prints children index without reports

- **WHEN** `kanban_show` runs for a parent whose show JSON has two children, each with a `workReport` on the child cards themselves
- **THEN** content includes a `Children:` section with both id/title/columnId lines and does not include those children's workReport texts in that section

#### Scenario: Show child still prints its work report

- **WHEN** `kanban_show` runs for a `done` child with `workReport: 'built it'`
- **THEN** content includes `Work report: built it`
