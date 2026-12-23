## Context

`question-asked` уже приходит с `content: true`. Сервис читает kind и id для auto-answer и игнорирует `content.ask`. `planOriginCatalog` собирает ход из `card.awaiting_input` и шлёт `Reason: awaiting input (<kind>)`. Живая спека запрещает писать `blockReason` на маркере ожидания.

Хост для формы отдаёт `title` и видимые `fields`. Для страницы — только `title`. Если render вызван без title и без html-заголовка, title равен `Page`. Тело UI в событие не входит. Service host не умеет читать сообщения сессии.

## Goals / Non-Goals

**Goals:**

- Origin-ход лида содержит текст вопроса, который был на `question-asked`.
- Текст переживает reload каталога.
- Маркер ожидания по-прежнему не пишет `blockReason`.

**Non-Goals:**

- Показ текста в `kanban_show`, list, diagnostics или UI.
- Текст permission и poller `unknown`.
- Доставать тело render-страницы вне `content.ask`.
- Чинить очередь `session.send` за открытой страницей.
- Новые лимиты и обрезка сверх живого `GUEST_ATTACH_TEXT_MAX`.

## Decisions

1. **Текст на событии, не на карточке.** Origin читает журнал. Карточка остаётся без `blockReason`. Старые события без `questionText` валидны.

2. **Сборка только из `content.ask`.** Форма: непустой title, затем по полям непустые title, description и option label, через `\n`. Страница: непустой после trim title, сохранённый как пришёл. Пустой результат — поле отсутствует.

3. **Команда `blockAwaitingInput`.** Необязательный `questionText` только при `kind: 'question'`. Иначе команда бросает ошибку и ничего не пишет.

4. **Ход лида.** Если у события есть `questionText`, после `Reason:` добавляется строка `Question: ` плюс текст без дополнительной нормализации. Иначе ход прежний.

5. **Длина.** Слишком длинный ход не отправляется и не claimится, как сейчас. Отдельной обрезки `questionText` нет.

## Risks / Trade-offs

- [Страница без title даёт `Page`] → Это текст хоста. Сервис не подставляет UI и не зовёт `lastReply`.
- [Длинная форма не влезает в `GUEST_ATTACH_TEXT_MAX`] → Ход не уходит, как любой oversized origin prompt. Лимит уже живой.
- [Старый журнал] → Отсутствие поля не ломает загрузку.

## Migration Plan

Новых миграций нет. После выкладки новые `question-asked` пишут `questionText`, когда текст есть. Уже доставленные seq не пересылаются.

## Open Questions

- Нет.
