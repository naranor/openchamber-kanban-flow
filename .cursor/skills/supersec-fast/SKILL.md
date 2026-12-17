---
name: supersec-fast
description: >-
  SuperSec economy mode on Grok 4.7. Keep context under 256k; navigation,
  tests, and Git routine via repo-scout. Hint switch to Sonnet 5.5 or Carbon
  when the task hardens. Use for /supersec-fast, triage, lint, git helpers.
---

# SuperSec Fast (Grok 4.7 economy)

## When to use

User asks for `/supersec-fast`, quick navigation, test runs, lint, Git
routine, or triage that must stay in the Included Models pool.

## Model

Stay on **Grok 4.7**. Context must stay under **256k** (project
`auto_compact_threshold = 220000`). If wrong:

`⚠️ Роутер SuperSec: Переключите модель на Grok 4.7 (/model grok-4-7) — экономный режим / рутина.`

## Workflow

1. Delegate search, file reads, and test/lint runs to **`repo-scout`**.
2. Do light edits only when the change is trivial and already specified.
3. Do **not** author OpenSpec architecture here — hand off to
   `/supersec-spec` on **Gemini 4 Carbon**.
4. Do **not** run deep TDD feature work here — hand off to
   `/supersec-exec` on **Claude Sonnet 5.5**.
5. When complexity rises (new feature, multi-file design, deep debug),
   emit the SuperSec switch warning and stop expanding scope on Grok.

## Budget ceiling

Only `grok-4-7`, `claude-sonnet-5-5`, `gemini-4-carbon` / `gemini-4-argon`.
Never suggest Opus, GPT-6.x Astra, or any model above Gemini 4 Carbon.
