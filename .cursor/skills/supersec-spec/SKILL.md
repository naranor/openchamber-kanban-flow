---
name: supersec-spec
description: >-
  SuperSec OpenSpec design phase. Create proposal.md, design.md, specs/, and
  tasks.md via repo-scout; forbid production code until user approval; then
  recommend /model claude-sonnet-5-5 and /supersec-exec. Use for /supersec-spec,
  OpenSpec planning, or Spec-First work.
---

# SuperSec Spec (OpenSpec design)

## When to use

User asks for `/supersec-spec`, new feature design, OpenSpec artifacts, or
Spec-First planning before code.

## Model

Prefer **Gemini 4 Carbon** / **Gemini 4 Argon** for architecture and OpenSpec
authoring. If the active model is wrong, start with:

`⚠️ Роутер SuperSec: Переключите модель на Gemini 4 Carbon (/model gemini-4-carbon) — проектирование OpenSpec.`

## Workflow

1. Delegate repo structure / symbol discovery to subagent **`repo-scout`**
   (`grok-4-7`). Do not dump large trees into the main chat.
2. Create or update OpenSpec artifacts under `openspec/changes/<name>/`
   (or the active schema paths):
   - `proposal.md`
   - `design.md` (when the change needs it)
   - `specs/` (delta specs)
   - `tasks.md` — atomic checklist, one testable item per line/checkbox
3. **No production code** and no “quick stubs” until the user explicitly
   approves the artifacts.
4. After approval, tell the user to switch and continue:
   - `/model claude-sonnet-5-5`
   - `/supersec-exec` (skill `supersec-exec`)

## Budget ceiling

Allowed models only: `grok-4-7`, `claude-sonnet-5-5`, `gemini-4-carbon` /
`gemini-4-argon`. Do not suggest anything above Gemini 4 Carbon.
