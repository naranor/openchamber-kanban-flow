# Uniform parent/child: статус parent не блокирует старт child

- **Слой:** `domain`
- **Триггер / Контекст:** decompose/join, claim/start, review/done, link/unlink, delete; любые рассуждения «ребёнок не стартует, пока parent открыт»

## Как не надо делать

Вводить `blockingOpenParentsOf`, demotion `ready→todo` при link/create с open parent, cascade `todo↔ready` при close/reopen/delete parent, или gate start/claim/review/done по `openParentsOf`. Это создаёт deadlock с правилом «parent не Ready, пока children не Done» и ломает параллельный старт sibling/leaf после decompose.

## Как надо делать

Единое правило для любых parent/child:

1. Parent не входит в `ready` / не стартует, пока есть unfinished direct children (`done`/`archived` only).
2. Статус parent **не** влияет на старт/claim/review/done child.
3. `openParentsOf` — только query (prompt/UI), не gate.
4. Join decomposed parent в `ready` после закрытия всех children — оставить; спец.эпик-исключения (`triageDecomposedChildIds` в start-gate) — убрать.

## Почему

Parent→child как «сначала parent» конфликтует с Ready-gate по unfinished children. Product-модель: children бегут сами; parent — assembler после join.

## Чем проверено

`bun run check` зелёный на ветке `uniform-parent-child` (lint, typecheck, 1287 tests, build, verify:manifest).
