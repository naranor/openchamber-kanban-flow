# Отчёт: чего не хватает доске до автономной работы агентов

Дата: 2026-12-15. Состояние кода: `master` на `c9a13ca` (после `hermes-aligned-board-hardening`, спеки синхронизированы).
Метод: три независимых разбора кода с доказательствами (приём и декомпозиция; исполнение и завершение; механизмы Hermes) плюс предыдущее сравнение с Hermes + Nerve (`dev/hermes-kanban-prompt-re/`).
Анализ читал код, тесты не запускались.

## 1. Цель

Пользователь ставит задачу агенту. Агент сам создаёт карточки на доске. Карточки при необходимости декомпозируются. Вся автоматизация доводит работу до финального результата без ручных шагов человека.

Цепочка: **вход → декомпозиция → старт → исполнение → ревью → сборка итога → доставка результата**.

Вывод: диспетчер, claim, nudge и waiting-input уже работают без UI. Цепочка рвётся на каждом из семи звеньев. Звенья 1, 2, 4, 5, 6 и 7 требуют кода. Звено 3 частично закрывается настройками.

## 2. Что уже есть (не ломать)

- Двухфазный claim без lease: `src/service/dispatcher.ts:prepareNextClaim`, `src/domain/board.ts:claimCardRunning`, `attachClaimedSession`.
- Сервис стартует сессии без открытой доски: `src/service/main.ts:listen`, `scheduleStartupClaims`.
- Stop/recovery nudge и бюджет `nudgeMaxAttempts`: `src/service/app.ts:nudgeFollowUp`, `src/service/sessionEvents.ts`.
- Waiting-input: парковка в `blocked` и возобновление: `src/service/waitingInputPoller.ts`.
- 16 инструментов `kanban_*` в `src/plugin/index.ts`, включая `kanban_clarify`, `kanban_decompose`, `kanban_request_triage`.
- Граф родитель/ребёнок, каскад `todo → ready` при закрытии родителя: `src/domain/board.ts:moveCardInternal`.
- Swarm-шаблон: `src/service/swarmWire.ts:expandApplySwarmTemplate` (корень сразу `done`, воркеры, verifier, assembler).
- Идемпотентное создание: `board.idempotencyKeys`.
- Атомарная запись каталога, `hostCallTimeoutMs`, `dispatchFailureLimit`.

## 3. Разрывы по звеньям

Нумерация `G1…G28` сквозная. На неё ссылается `queue.md`.

### Звено 1. Вход: задача не превращается в карточки

| № | Разрыв | Доказательство | Вес |
| --- | --- | --- | --- |
| G1 | Реплика пользователя не превращается в карточки. Плагин регистрирует только инструменты и не даёт модели инструкции «создай карточки». Единственный вход — явный вызов `kanban_create`. | `src/plugin/index.ts:setup` | blocker |
| G2 | Доска не находится. `boardSlug` обязателен на каждом инструменте, фолбэка нет. Инструмента списка досок и карточек нет (`kanban_list` отсутствует). `GET /v1/boards` есть только у гостя. | `src/plugin/index.ts:tool`, спека `agent-board-tools` «Required boardSlug», `src/ui/boardReady.ts:loadServiceDocument` | blocker |
| G3 | `kanban_create` не принимает `description`, `priority`, `assigneeProjectId`. Домен всегда пишет `description: ''`. Инструмента правки карточки нет. | `src/plugin/index.ts:kanban_create`, `src/domain/board.ts:createCard` | high |
| G4 | Создание разрешено во все 8 колонок без гейта. `ready` при открытом родителе молча становится `todo`. `ready` без проекта не стартует. `running`, `done`, `review` создаются без сессии. | `src/plugin/index.ts:COLUMN_IDS`, `src/domain/board.ts:createCard` | high |
| G5 | Граф одним вызовом не создать. `kanban_create` создаёт один узел, `parentIds` — только существующие id. Инструментов `link`/`unlink` у агента нет, хотя домен и UI их имеют. Единственный атомарный граф — `kanban_decompose` по карточке, уже лежащей в `triage`. | `src/domain/board.ts:validateCreateParentIds`, `linkCardParent`, `src/service/triageWire.ts:expandDecomposeTriageCard` | high |
| G6 | Повтор `idempotencyKey` возвращает старый `cardId` и игнорирует новый payload. Повтор decompose возвращает notice без id детей. Ключи детям decompose не пишутся. | `src/service/app.ts` replay `idempotencyKeys`, ветка `triage_children_already_created` | med |
| G7 | Проект для диспетчера (`assigneeProjectId`) агент назначить не может: в `kanban_create` поля нет, инструмента assign нет, списка проектов у агента нет. Имена проектов резолвит только гость (`resolveProjectName`). Без проекта старт отклоняется (`Project is required to start`). Запасного «проекта по умолчанию» нет. | `src/domain/board.ts:validateCardReadyToStart`, `src/domain/triageGuest.ts:resolveProjectName` | blocker |
| G28 | Протокол воркера — два предложения. Нет режима оркестратора (fan-out `kanban_create`, решения в тела обоих детей, `kanban_complete` себя), нет «сначала `kanban_show`», нет «не завершай недоделанное», нет follow-up через `kanban_create`. | `src/domain/board.ts:SESSION_START_PROTOCOL` | high |

### Звено 2. Декомпозиция: работает только при открытом UI

| № | Разрыв | Доказательство | Вес |
| --- | --- | --- | --- |
| G8 | `autoDecompose` выключен по умолчанию. Включает только человек переключателем в UI. Инструмента для агента нет. | `src/domain/board.ts` (флаг доски), `src/ui/boardDispatcherSettings.ts` | high |
| G9 | Триггер не срабатывает на создание карточки. Спека обещает «create into triage runs decompose», код — нет. `trackAutoDecompose` вызывается только в конце `applyTriageCommand`. `ready()` помечает все текущие triage-карточки как уже известные и ничего не запускает. Карточки, созданные при закрытом UI, навсегда остаются в `triage`. Ошибка авто-пути не ретраится и не показывается. | `src/ui/boardReady.ts:trackAutoDecompose`, `resetTriageSeedForSlug`, `applyAndSave` | blocker |
| G10 | Модель вызывается только в госте (`host.generate` из `src/host/generate.ts:generateText`). Сервис и плагин модель не вызывают, спека `board-service` это запрещает. `NO_MODEL`, `MODEL_FAILED`, битый JSON оставляют карточку в `triage` без повтора. | `src/host/generate.ts`, `openspec/specs/board-service/spec.md` | blocker |
| G11 | Взаимный замок после decompose. Каждый ребёнок обязан ссылаться на родителя. Родитель уходит в `todo`. Дети не стартуют, пока родитель открыт (`Cannot start card while direct parents are open`). Родителя нельзя перевести в `ready`, пока дети не `done`. | `src/service/triageWire.ts:expandDecomposeTriageCard`, `src/domain/board.ts:listDispatchClaimCandidates`, `unfinishedDirectChildren`, `moveCardInternal` | blocker |
| G12 | Нет сборки итога. `parentIds` — это зависимость, а не эпик. Закрытие родителя каскадом открывает детей, обратного «все дети `done` → закрыть родителя» нет. `childProgressOf` — только подпись в UI. Единственный assembler — в swarm-шаблоне, и только из UI. Hermes решает это инверсией графа: корень становится ребёнком всех детей и снова стартует как join. | `src/domain/board.ts:moveCardInternal`, `childProgressOf`, `src/service/swarmWire.ts` | blocker |

### Звено 3. Старт и исполнение

| № | Разрыв | Доказательство | Вес |
| --- | --- | --- | --- |
| G13 | Пока не задан `maxConcurrentRunning`, диспетчер не стартует ни одной сессии. `createEmptyBoard` его не ставит. `maxConcurrentRunningPerProject` без глобального потолка ничего не берёт. Это явное поведение («неустановлено = выключено»), не баг, но человек должен заметить причину простоя. | `src/service/dispatcher.ts:prepareNextClaim`, `src/domain/board.ts:createEmptyBoard` | high, настройка |
| G14 | Карточка `running` без `assigneeSessionId` после обрыва между фазой 1 claim и attach. Старт сервиса берёт только `ready`. Слот занят навсегда. У Hermes это `reconcile_orphaned_running`. | `src/domain/board.ts:claimCardRunning`, `src/service/dispatcher.ts:commitClaimAfterStart` | high |
| G15 | Периодического тика нет. `scheduledAtIso` в будущем пропускается, пока кто-то ещё раз не разбудит доску. Маршрут `POST /v1/dispatcher/tick` есть, но по таймеру его никто не вызывает. | `src/domain/board.ts:listDispatchClaimCandidates`, `src/service/app.ts` | high |
| G16 | Потерянный ход оставляет карточку в `running`. События игнорируются для субагентов (`parentId !== null`), для нескольких карточек на одной сессии, для goal-карточек. Ответ `ok: false` при ошибке каталога заставляет хост глушить события. Idle-review работает только не для goal и только при заданных `waitingInputPollSeconds` и `idleTicksBeforeReview`. | `src/service/app.ts:handleSessionEvent`, `src/service/sessionEvents.ts:findSessionCards`, `src/service/waitingInputPoller.ts:tick` | high |
| G17 | Счётчик отказов (`dispatchFailureCount`) растёт только при ошибке старта. Срыв хода посреди работы в него не входит. У Hermes единый `consecutive_failures` для spawn, crash, timeout. | `src/service/dispatcher.ts:recordStartFailure` | med |
| G18 | При пустом `dispatchFailureLimit` провал старта ведёт к вечному повтору. При заданном карточка паркуется в `blocked`/`needs_input`, и дальше её снимает только человек. | `src/service/dispatcher.ts:recordStartFailure` | med |

### Звено 4. Ревью и завершение

| № | Разрыв | Доказательство | Вес |
| --- | --- | --- | --- |
| G19 | Колонка Review не закрывается сама. После исчерпания nudge карточка уходит в `review`, сессия останавливается. В `done` её переводит только явный `approveReview`. Диспетчер Review не клеймит. Настройки «пропустить ревью» нет. | `src/service/sessionEvents.ts:planSessionEvent`, `src/service/app.ts:nudgeFollowUp`, `src/domain/board.ts:approveReview`, `validateCardReadyToStart` | blocker |
| G20 | `blocked`/`needs_input` снимает `assigneeSessionId`. Разблокирует только UI или другая сессия через `kanban_unblock`. Наблюдателя доски нет. | `src/domain/board.ts:planBlockCard`, `unblockCard` | high |
| G21 | `question-asked` и `permission-asked` паркуют карточку в `blocked` + `awaitingInput`. Ответить должен человек в сессии хоста. Поллер только возвращает карточку в `running`, когда сессия снова `busy`. | `src/service/sessionEvents.ts:planSessionEvent`, `src/service/waitingInputPoller.ts:tick` | high |
| G22 | Судья цели живёт в открытой панели (`runGoalLoop` → `host.generate`). Без UI карточка с целью остаётся в `running` и держит слот. События хода для `goal === true` игнорируются. Вердикт `match` колонку не меняет. Если панель закрылась во время `generateText`, цель висит `pending`. | `src/ui/goalLoop.ts:runGoalLoop`, `inspectCard`, `src/ui/boardReady.ts:runGoalCatchUp`, `src/domain/goalLoop.ts:applyGoalJudge` | blocker |
| G23 | Производственный порт PR-проверок всегда `inaccessible`. Карточка с `prCompletionContract` или `prBoundUrl` в `done` не уходит. UI создания контракта скрыт. | `src/service/prCompletionChecks.ts:createUnavailablePrCompletionChecksPort` (подключён в `src/service/main.ts`), `src/service/app.ts:assertDoneEligible` | med (только если контракт задан) |
| G24 | Нет протокола «заверши карточку, если ждут QA/release-дети». Hermes отпускает таких детей через `kanban_complete` родителя и запрещает sticky-block. | `SESSION_START_PROTOCOL` | med |

### Звено 5. Оркестрация, доставка, диагностика

| № | Разрыв | Доказательство | Вес |
| --- | --- | --- | --- |
| G25 | Роли оркестратора нет. Плагин регистрирует все 16 инструментов любой сессии (решение владельца 7 от 2026-12-15). Воркер может вызвать `kanban_unblock` и произвольный `kanban_move`. Никто не смотрит на доску целиком: не разблокирует, не переназначает, не собирает итог. У Hermes это профиль плюс секция `KANBAN_GUIDANCE` плюс два скрытых от воркера инструмента (`kanban_list`, `kanban_unblock`). | `src/plugin/index.ts`, Hermes `tools/kanban_tools.py:_ORCHESTRATOR_TOOLS` | high |
| G26 | Результат не доходит до заказчика. `completionSummary` и вложения остаются на карточке. В исходную сессию агента ничего не приходит. Подписки на события нет. У Hermes: подписчик, `_WAKE_KINDS` (completed, gave_up, crashed, timed_out, blocked, review_requested, block_loop_detected) и доставка артефактов в чат. | `src/domain/board.ts:completeCard`, Hermes `gateway/kanban_watchers_notifier.py` | blocker |
| G27 | Нет диагностики простоя. Оператор не видит причину, когда «ready есть, а стартов нет», когда дети ждут родителя, когда повторяется отказ старта. У Hermes — `kanban_diagnostics.py:compute_task_diagnostics`. | — | med |

## 4. Что закрывается настройкой, что требует кода

| Остановка | Настройка | Нужен код |
| --- | --- | --- |
| Диспетчер не стартует (G13) | `maxConcurrentRunning` в настройках доски | заметная причина простоя (G27) |
| Нет idle-review и опроса (G16) | `waitingInputPollSeconds`, `idleTicksBeforeReview` | goal-карточки, `ok:false` |
| Нет проекта (G7) | назначить в UI | поле в `kanban_create`, проект по умолчанию |
| Авто-decompose (G8) | переключатель в UI | запуск из сервиса, триггер на создание |
| Всё остальное | — | да |

Настройки полной автономии не дают, они только убирают часть остановок.

## 5. Как это устроено у Hermes (что переносить)

Hermes замыкает цикл без человека такими механизмами. Колонка «Есть у нас» — состояние на `c9a13ca`.

| Механизм Hermes | Файл:символ | Есть у нас |
| --- | --- | --- |
| Оркестратор = профиль с видимыми `kanban_list`, `kanban_unblock` | `tools/kanban_tools.py:_visible`, `_ORCHESTRATOR_TOOLS` | нет |
| `KANBAN_GUIDANCE`, режим оркестратора | `agent/prompt_builder.py:KANBAN_GUIDANCE` | частично (2 строки) |
| `kanban_create` fan-out с `parents` | `tools/kanban_tools.py:_handle_create`, `kanban_db_graph.py:initial_task_state` | частично (один узел) |
| `recompute_ready` на каждом тике и после `complete` | `kanban_db.py:recompute_ready` | каскад есть, тика нет |
| Aux-decompose инвертирует граф: корень ждёт всех детей | `kanban_db_graph.py:decompose_triage_task` | нет |
| `auto_decompose_tick` в диспетчере, без UI | `gateway/kanban_watchers_dispatcher.py:auto_decompose_tick` | нет, только UI |
| `default_assignee` | `kanban_db_default_assignee.py:apply_default_assignee` | нет |
| Диспетчер-демон 60 с, reclaim, orphan reconcile | `kanban_db_dispatch.py:dispatch_once`, `_run_reclaim_phase` | нет тика и reclaim |
| Review-lane + `sdlc-review` | `kanban_db.py:claim_review_task` | нет |
| Notifier wake оркестратора/подписчика | `gateway/kanban_watchers_notifier.py` | нет |
| Единый брейкер `consecutive_failures` | `kanban_db_dispatch.py:_record_task_failure` | частично (только старт) |
| Диагностика | `kanban_diagnostics.py` | нет |
| Доставка артефактов в чат | `_deliver_kanban_artifacts` | нет |

Не переносим из Nerve без решения владельца: токенный бюджет, ROI-роутер, kill switch, K1/K4/K5, жёсткий bounce `kanban_block` (нужен sidecar).

## 6. Решения владельца, без которых нельзя начинать

Ни один из пунктов не вводит число или дефолт без согласия.

- **D1. Откуда модель для specify/decompose/судьи цели.**
  - (a) Разрешить сервису вызывать модель. Сейчас спека `board-service` запрещает. Нужно проверить, есть ли у host-сервиса вызов генерации.
  - (b) «Triage как работа»: диспетчер стартует агентскую сессию на карточке в `triage` с промптом specify/decompose, агент зовёт `kanban_clarify`/`kanban_decompose`. Модель в сервисе не нужна, механизм сессий уже есть. Рекомендуется.
  - (c) Оставить только UI. Автономия при закрытом UI невозможна.
- **D2. Таймер диспетчера.** Спека запрещает собственный cron без одобренного `service.schedule`. Предложение: использовать тот же интервал `waitingInputPollSeconds` (решение 1 от 2026-12-15), пусто = тика нет. Нового параметра не вводится.
- **D3. Определение осиротевшего `running`.** Предложение без числа: `running` без `assigneeSessionId`, у которого в этом процессе нет незавершённого claim. Порог времени не нужен.
- **D4. Политика ревью.** Настройка доски вида «человек / автоаппрув / агент-ревьюер». Пусто = как сейчас (человек). Названия и семантика требуют одобрения.
- **D5. Проект по умолчанию.** Явная необязательная настройка доски. Пусто = как сейчас.
- **D6. Источник «исходной сессии».** Нужно проверить, отдаёт ли контекст инструмента плагина id вызывающей сессии, и что именно уходит в сессию заказчика (summary, пути вложений) и по каким событиям.
- **D7. Роли инструментов.** Предложение: сессия, являющаяся `assigneeSessionId` бегущей карточки, считается воркером и не видит `kanban_unblock` и произвольный `kanban_move`. Это отменяет решение владельца 7 («все tools всем сессиям»), нужно явное подтверждение.
- **D8. Семантика join.** Корень после decompose: (a) снова `ready` и стартует как assembler с данными детей, (b) закрывается автоматически сводным `workReport`. Нужно выбрать.
- **D9. Лимиты брейкера на срыв хода.** Переиспользовать существующие `dispatchFailureLimit`/`nudgeMaxAttempts` или вводить новый. Новый лимит — только с одобрением числа.
- **D10. PR-ворота.** Вне автономии: цепочка работает для карточек без `prCompletionContract`.

## 7. Источники

- Разбор приёма и декомпозиции, разбор исполнения и завершения, разбор механизмов Hermes (субагенты, 2026-12-15).
- `dev/hermes-kanban-prompt-re/REPORT.md`, `analysis/IMPROVEMENTS.md`, клоны `hermes-agent` (пин `6cef38a0…`) и `hermes-nerve` (`0.4.15`).
- Живые спеки `openspec/specs/*` после архивации `hermes-aligned-board-hardening`.
