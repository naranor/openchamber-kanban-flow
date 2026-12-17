## Context

Decompose already creates linked children. Session start today injects **parent** run blocks into a **child** prompt (`run-history`). The owner needs the reverse direction for **parent** execution without pasting every child's `workReport` / `completionSummary` into the start text (OpenChamber `GUEST_ATTACH_TEXT_MAX` rejects oversize prompts; truncation is forbidden).

## Goals / Non-Goals

**Goals:**
- Bounded parent start prompt: direct children as id+title (+ boardSlug + tool directive).
- Agent loads each child's results via `kanban_show` / `GET /v1/cards/:id`.
- Lightweight `children` index on show for discovery.

**Non-Goals:**
- Embedding child report bodies in the start prompt.
- Auto-rollup into parent description when children Done.
- Service/plugin LLM calls.
- Changing decompose wire/child-creation mechanics (optional prompt wording only if needed).
- Invented limits, defaults, or silent truncation.

## Decisions

1. **Signature** — `buildSessionStartPrompt(board, card, boardSlug)` / `WithPin` take slug so the directive can name a concrete `kanban_show` boardSlug. All start call sites already know the slug.
2. **Index source** — `childCardsOf` only (direct children), same order everywhere (prompt, show JSON, kanban_show).
3. **Payload path** — reuse living child show fields (`workReport`, `completionSummary`, comments, `runAttempts`); no new card fields.
4. **Show shape** — `children: [{ id, title, columnId }]` omit when empty; never put reports on index entries.

## Risks / Trade-offs

- [Weak model skips tools] → Mitigation: imperative MUST copy in the start prompt; show index reinforces discovery.
- [Many children still long titles] → Mitigation: titles already constrained elsewhere; oversize still hard-fails (correct); no silent drop.
- [Signature churn] → Mitigation: three call sites + tests in one change.

## Migration Plan

Ship behind normal extension rebuild/install. Existing boards need no data migration. Old two-arg prompt helpers disappear with the build.

## Open Questions

None blocking apply; exact instruction string is locked in the `run-history` delta.
