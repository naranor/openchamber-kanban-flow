## Context

Кнопки «Specify» и «Decompose» в `src/ui/boardReady.ts` вызывают `generateText` → `host.generate`, парсят JSON и делают composite apply. `surfaceRenderer` ставит `triageBusy`, дизейблит кнопки, включает `holdsDrafts` и при Close игнорирует поздний результат. Guest HostClient умеет `generate`. Service host умеет только sessions. Живые спеки: service MUST NEVER call a model. Диспетчер уже стартует triage-сессию без UI, но только при заданном `maxConcurrentRunning`.

## Goals / Non-Goals

**Goals:**

- Клик «Specify» / «Decompose» запускает операцию в сервисе.
- Операция продолжается при закрытой панели, закрытой детали и смене карточки.
- UI не блокируется ожиданием модели.
- Сервис и plugin по-прежнему не вызывают модель.

**Non-Goals:**

- Менять автоматический dispatcher claim, cap или failure limit.
- Переносить goal-loop generate в сервис.
- Удалять domain helpers `triageGuest.ts`, если их ещё держат тесты; кнопки их больше не вызывают.
- Новые лимиты, ретраи, таймауты.

## Decisions

1. **Сервисная сессия, не guest generate.** `host.generate` нет у service host. Fire-and-forget в iframe не переживает закрытие панели. Выбран `POST /v1/triage/run`.

2. **Не новый APPLY_TYPES.** Старт сессии уже вне apply (`/v1/session/start`). Тело только `{ boardSlug, cardId, mode }`. Guest не шлёт prompt/model.

3. **Тот же two-phase triage claim.** Phase 1: `triageAgentPending`, колонка остаётся `triage`. Phase 2: `sessions.start` вне mutex. Attach пишет `assigneeSessionId`. Это уже переживает закрытый UI.

4. **Ручной старт не ждёт cap.** `maxConcurrentRunning` выключает автозапуск, не кнопку человека. Повтор при pending/session — именованная ошибка `Triage is already running: <id>`. Проект: карточка или `defaultProjectId`, иначе `Project is required to start`.

5. **Mode в промпте.** `decompose` использует живой `buildTriageAgentPrompt`. `specify` добавляет явную инструкцию: не создавать children, уточнить карточку и завершить triage живыми clarify/leave правилами.

6. **UI без triageBusy.** Короткий HTTP-старт не включает `holdsDrafts`. Ошибка старта показывается в `section.card-triage`. Дальше UI только live reload.

## Risks / Trade-offs

- [Specify больше не one-shot JSON] → Агент использует `kanban_clarify` и живые leave-правила; промпт режима specify запрещает children.
- [Кнопка требует проект] → Та же ошибка, что у triage claim; UI показывает её в секции.
- [Ручной старт обходит cap] → Это явное действие человека, не скрытый автозапуск. Автоclaim не меняется.
- [Гонка с dispatcher claim] → Тот же pending/session exclusion, что у claim: второй старт не создаёт вторую сессию.

## Migration Plan

После реализации пересобрать `panel/*.js` и `service/main.js`. Откат — вернуть guest generate path. Новых полей документа нет: используются живые `triageAgentPending`, `assigneeSessionId`, `triageAgentError`.

## Open Questions

Нет.
