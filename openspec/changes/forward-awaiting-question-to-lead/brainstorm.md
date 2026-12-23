## Design Summary

Когда исполнитель ждёт ответа, сервис ставит карточку в `blocked` с `awaitingInput` и шлёт исходной сессии только `Reason: awaiting input (question)`. Текст вопроса лид не получает. Нужно пробросить в ход лида тот текст вопроса, который хост уже кладёт в `question-asked`.

`blockReason` и comments по-прежнему не пишутся: это живой контракт `waiting-input-session-resume`. Текст живёт на событии `card.awaiting_input` и попадает в origin-ход.

## Alternatives Considered

### Alternative A: Писать текст в `blockReason`

- **Approach**: `blockAwaitingInput` сохраняет текст вопроса как `blockReason`, origin уже умеет слать `Reason`.
- **Pros**: `kanban_show` сразу показывает причину без нового поля.
- **Cons**: Живая спека запрещает маркеру менять `blockReason`. Смешивает typed block и ожидание ответа. Ломает resume и unblock-контракт.
- **Why not chosen**: Противоречит зафиксированному маркеру ожидания.

### Alternative B: Читать тело страницы из сессии исполнителя

- **Approach**: После `question-asked` сервис читает UI/`sessions.lastReply` и шлёт лиду найденный текст.
- **Pros**: Для страницы без `title` хост сейчас отдаёт только fallback `Page`, а сам вопрос лежит в UI.
- **Cons**: У service host нет API чтения сообщений. `lastReply` — прошлый завершённый ответ, не открытый вопрос. Чтение чужой БД — скрытая связка.
- **Why not chosen**: Нет контрактного источника тела страницы. Нельзя подменять текст догадкой.

### Alternative C: Сохранить текст ask-события на `card.awaiting_input` и добавить его в origin-ход

- **Approach**: Из `content.ask` собрать текст вопроса, положить необязательный `questionText` на событие, origin-ход дописывает `Question: <questionText>`.
- **Pros**: Берёт только то, что хост уже отдал сервису. Не трогает `blockReason`. Текст переживает reload, потому что origin читает журнал.
- **Cons**: Для page хост отдаёт только `title`. Если агент не задал title, лид получит `Page`, а не тело UI.
- **Why not chosen**: Это выбранный подход.

## Agreed Approach

Alternative C.

Допущения, зафиксированные для `/opsx:ff`:

- В лид — только origin-ход. `kanban_show`, `kanban_list`, diagnostics и UI в это изменение не входят.
- Текст берётся только из `question-asked` content. `permission-asked` и poller `unknown` оставляют текущий ход без `Question:`.
- Форма: непустой `title`, затем для каждого видимого поля непустые `title`, `description` и `label` вариантов, в порядке полей хоста. Пустые куски пропускаются. Куски соединяются переводом строки.
- Страница: `ask.title` как пришёл, если после trim он не пустой. Fallback хоста `Page` — это и есть текст, который хост отдал; сервис его не подменяет.
- Нет content, чужой `content.type`, пустой собранный текст: событие без `questionText`, ход как сейчас.
- `questionText` не пишется на карточку и не становится `blockReason`.
- Успешный auto-answer карточку не блокирует и ход лиду не шлёт. Неудачный auto-answer, который всё же делает `blockAwaitingInput`, текст вопроса сохраняет, если он есть.
- Если собранный origin-ход длиннее `GUEST_ATTACH_TEXT_MAX`, действует живое правило: ход не отправляется и seq не claimится. Новой обрезки нет.
- Зависание `session.send` лида за открытой страницей исполнителя вне этого изменения.

## Key Decisions

- Поле события: необязательный `questionText` только у `card.awaiting_input` с `awaitingInput: 'question'`.
- `blockAwaitingInput` принимает необязательный `questionText`. Для `permission` и `unknown` поле отвергается.
- Origin читает `questionText` с события, не с карточки.
- Старые события без поля остаются валидными.

## Open Questions

- Нет. Тело render-страницы хост в `question-asked` не кладёт; это ограничение хоста, не скрытый fallback.
