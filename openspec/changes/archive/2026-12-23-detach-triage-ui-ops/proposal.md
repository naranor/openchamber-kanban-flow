## Why

Сейчас «Specify» и «Decompose» выполняются в iframe: `host.generate`, затем apply. Пока идёт generate, UI держит `triageBusy`, блокирует Escape и смену карточки, а закрытие детали отбрасывает результат. Закрытая панель обрывает операцию. Нужно, чтобы клик только запускал работу в keep-running сервисе, а поверхность оставалась свободной.

## What Changes

**Ручной Specify / Decompose**
- From: guest `host.generate` + composite apply внутри UI; `triageBusy` блокирует деталь; закрытие детали отменяет результат.
- To: UI вызывает `POST /v1/triage/run`; сервис стартует triage-сессию; UI не ждёт модель и не блокируется; закрытие UI не останавливает сессию.
- Reason: `host.generate` доступен только guest surface; сервис уже умеет вести triage без UI.
- Impact: Specify/Decompose требуют проект как старт triage-агента; one-shot JSON generate для кнопок уходит.

**UI busy**
- From: кнопки disabled, `holdsDrafts` включает triage, Escape и card press заблокированы.
- To: клик не ставит triage busy; прогресс читается с карточки (`triageAgentPending`, `assigneeSessionId`, `triageAgentError`).
- Reason: UI не должен блокироваться.
- Impact: деталь можно закрыть во время работы агента.

Автоматический dispatcher claim не меняется. Goal-loop по-прежнему единственный guest `host.generate`.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `triage-orchestration`: кнопки больше не вызывают guest generate; ручной старт идёт через сервисную сессию; UI не abandon'ит работу.
- `board-service`: новый `POST /v1/triage/run`; сервис по-прежнему не вызывает модель.
- `board-dispatcher`: ручной старт одной triage-карточки не зависит от `maxConcurrentRunning`; claim loop без изменений.
- `card-editing`: `triageBusy` больше не держит drafts и не блокирует Escape/смену карточки.
- `live-board`: live reload не сохраняет triage busy и не требует disabled кнопок.

## Impact

- `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`
- `src/service/app.ts`, triage claim/start helpers
- `src/domain/board.ts` (`buildTriageAgentPrompt` / mode prefix)
- tests for guest triage, service start, detail busy, live reload
- living specs listed above
