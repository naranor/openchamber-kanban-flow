## Design Summary

Кнопки «Specify» и «Decompose» сейчас гоняют `host.generate` внутри iframe панели/страницы, держат `triageBusy`, блокируют Escape и смену карточки, и при закрытии детали отбрасывают результат. `host.generate` есть только у guest `HostClient`. У keep-running сервиса generate нет: он стартует сессии. Поэтому ручной клик должен запускать ту же сервисную triage-сессию, что и диспетчер, а не generate в UI.

После клика UI только вызывает сервис и сразу возвращается. Работа живёт в сервисе, даже если панель закрыта. Доска и деталь не блокируются. Итог приходит через обычный live reload.

## Alternatives Considered

### Alternative A: Оставить guest generate, сделать fire-and-forget

- **Approach**: Клик запускает `host.generate` без `await` в обработчике и без `triageBusy`.
- **Pros**: Сохраняет текущие JSON-промпты и composite apply.
- **Cons**: Generate всё ещё привязан к iframe. Закрытие панели убивает операцию. Это не выполняет требование независимости от UI.
- **Why not chosen**: Операция по-прежнему зависит от открытой поверхности.

### Alternative B: Сервис вызывает модель сам

- **Approach**: Перенести generate+parse+apply в host-сервис.
- **Pros**: UI свободен, работа не зависит от iframe.
- **Cons**: Service host API не содержит `generate`. Живые спеки запрещают сервису вызывать модель. D1=A уже зафиксировал: сервис хранит сессии, модель вызывает агент.
- **Why not chosen**: Нет API и ломает запрет service LLM.

### Alternative C: Кнопки стартуют сервисную triage-сессию

- **Approach**: UI шлёт `POST /v1/triage/run` с `{ boardSlug, cardId, mode }`. Сервис по тому же двухфазному claim, что диспетчер, ставит `triageAgentPending`, стартует `sessions.start` с mode-промптом и сразу отвечает UI. Specify-режим запрещает новые children. Decompose-режим использует живой `buildTriageAgentPrompt`.
- **Pros**: Работа не зависит от UI. Сервис по-прежнему не вызывает модель. Уже есть pending/session/error и live reload.
- **Cons**: Ручной клик начинает требовать проект, как старт triage-агента. Поведение Specify меняется с one-shot JSON на агентный `kanban_clarify`.
- **Why not chosen**: Это выбранный подход.

## Agreed Approach

Alternative C.

Допущения, зафиксированные для `/opsx:ff`:

- Ручной клик — явное действие человека. Он не ждёт `maxConcurrentRunning`. Выключенный диспетчер не запрещает кнопку. Новых лимитов нет.
- Если на карточке уже `triageAgentPending` или `assigneeSessionId`, повторный клик отвергается именованной ошибкой, второй сессии нет.
- Проект: назначенный на карточке, иначе явный `defaultProjectId`. Если нет ни того ни другого — живая ошибка `Project is required to start`.
- Specify не создаёт children: агент уточняет карточку и завершает triage через живые clarify/leave правила.
- Decompose сохраняет живой triage-агентный контракт, включая specify-as-one-task.
- UI не ставит `triageBusy` и не включает triage в `holdsDrafts`. Короткий HTTP-старт не блокирует Escape, смену карточки и остальную доску. Прогресс виден по `triageAgentPending` / `assigneeSessionId` / `triageAgentError`.
- Закрытие детали, панели или смена доски не останавливает сессию и не отбрасывает apply.
- Guest `host.generate` остаётся только у goal-loop. Кнопки triage его не вызывают.
- Автоматический claim диспетчера не меняется.

## Key Decisions

- Новый маршрут `POST /v1/triage/run`, не новый `APPLY_TYPES`: старт сессии уже живёт вне apply, как `/v1/session/start`.
- `mode` только `specify` | `decompose`. Иное тело — `Invalid apply wire`.
- Промпт строится в сервисе. Guest не передаёт prompt/model.
- Успешный ответ после принятия старта: HTTP 200 с документом доски после phase-1 pending (или после attach, если attach успел). UI не ждёт конца хода агента.
- Ошибка старта пишется в `triageAgentError` по живым правилам диспетчера и показывается в `section.card-triage`.
- Оба surface: panel и page.

## Open Questions

- Нет. Goal-loop generate, swarm и dispatcher claim вне этого изменения.
