## ADDED Requirements

### Requirement: Markdown links use theme tokens

Rendered markdown links inside card description and comments MUST use a host `--oc-*` color (for example `--oc-primary` or `--oc-info`) suitable for text on `--oc-elevated` / board backgrounds. They MUST NOT rely solely on the user-agent default blue when that fails contrast on the host theme.

#### Scenario: Description link uses token color

- **WHEN** a card description contains a markdown link and detail is open
- **THEN** the link’s computed color comes from a host `--oc-*` token rule in guest CSS
