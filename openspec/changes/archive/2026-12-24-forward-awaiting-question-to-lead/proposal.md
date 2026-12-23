## Why

Лид получает только `Reason: awaiting input (question)` и не видит текст вопроса исполнителя. Карточка ждёт ответа, а исходная сессия не знает, о чём спрашивали. Нужно пробросить в origin-ход текст, который хост уже отдаёт в `question-asked`.

## What Changes

**Origin-ход при вопросе**
- From: `Kanban card <id> is blocked.` и `Reason: awaiting input (question)`.
- To: те же две строки, плюс `Question: <questionText>`, когда событие несёт непустой текст вопроса.
- Reason: лид должен видеть вопрос, а не только ярлык `question`.
- Impact: неломающее расширение хода. Старые события без текста сохраняют прежний ход.

**Событие ожидания**
- From: `card.awaiting_input` хранит только kind.
- To: для `question` событие MAY нести `questionText`, собранный из `content.ask`. Карточка по-прежнему не получает `blockReason`.
- Reason: origin читает журнал, не живое host-событие.
- Impact: старые записи без поля остаются валидными.

`permission`, poller `unknown`, `kanban_show`, list, diagnostics и UI не меняются.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `waiting-input-session-resume`: `blockAwaitingInput` и `card.awaiting_input` сохраняют текст вопроса из `question-asked`, не трогая `blockReason`.
- `board-service`: origin-ход для `card.awaiting_input` с `questionText` включает строку `Question:`.

## Impact

- `src/domain/board.ts`, `src/domain/events.ts`
- `src/service/sessionEvents.ts`, `src/service/originDelivery.ts`
- `src/store/boardRepository.ts`
- tests for awaiting input, session events, origin delivery, event log
- living specs listed above
