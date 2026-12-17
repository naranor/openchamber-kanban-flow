---
name: supersec-exec
description: >-
  SuperSec TDD execution (Superpowers). Take one tasks.md item at a time,
  Red-Green-Refactor, run tests via repo-scout, then call sec-reviewer.
  Use for /supersec-exec or implementing an approved OpenSpec change.
---

# SuperSec Exec (Strict TDD)

## When to use

User asks for `/supersec-exec`, apply/implement an approved OpenSpec change,
or run Superpowers-style TDD against `tasks.md`.

## Preconditions

- Approved OpenSpec artifacts exist (`proposal`, specs, `tasks.md`).
- If missing, stop and route to `/supersec-spec`.

## Model

Prefer **Claude Sonnet 5.5** for the TDD loop. If wrong:

`⚠️ Роутер SuperSec: Переключите модель на Claude Sonnet 5.5 (/model claude-sonnet-5-5) — цикл TDD-реализации.`

## Workflow

1. Pick **one** unchecked atomic item from `tasks.md`.
2. Optionally spawn **`code-worker`** for that single item (same TDD contract).
3. Cycle: **Red → Green → Refactor & Verify**.
4. Run tests/linters through **`repo-scout`**; keep only PASS/FAIL + essence
   in the main chat.
5. Mark the task done in `tasks.md` only after verify is green.
6. After a block of completed tasks (or before commit), spawn
   **`sec-reviewer`**. Proceed only on `VERDICT: APPROVE`; on
   `CHANGES_REQUESTED`, fix blockers and re-review.

## Hard rules

- One task at a time; no batch coding of the whole checklist.
- No production code without a failing test for the current task.
- Do not invent defaults, fallbacks, or limits outside the locked spec.
- Budget ceiling: only `grok-4-7`, `claude-sonnet-5-5`, `gemini-4-carbon` /
  `gemini-4-argon`.
