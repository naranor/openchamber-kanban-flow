# AGENTS.md

Инструкции для AI-агентов, работающих в этом репозитории.

## Проект

- Название: `openchamber-kanban-flow`
- Тип: расширение OpenChamber (rail panel + full-screen Kanban page)
- Стек: TypeScript (`strict`), `@openchamber/sdk`, `@openchamber/sdk/ui`, сборка и рантайм через Bun, линтинг и форматирование через Biome, тесты через `bun:test`

## Команды разработки

- Установка зависимостей: `bun install`
- Полный прогон качества (линтер + типы + тесты + сборка + валидация пакета OpenChamber): `bun run check`
- Проверка типов: `bun run typecheck`
- Линтер: `bun run lint`
- Форматирование: `bun run format`
- Тесты: `bun test`
- Сборка артефактов расширения: `bun run build`
- Проверка манифеста и HTML/JS-артефактов через SDK: `bun run verify:manifest`

## Особенности платформы OpenChamber

- OpenChamber загружает панель и страницу в sandboxed iframe без доступа к ES-модулям и внешним скриптам: клиентские бандлы (`panel/main.js`, `panel/page.js`) всегда собираются в формат `iife` (`target: browser`).
- При установке расширения по Git URL OpenChamber не запускает компиляцию, а копирует готовые артефакты из репозитория. Собранные бандлы (`panel/*.js`, а также при добавлении `service/main.js`, `plugin/index.js`) хранятся в репозитории и обновляются через `bun run build`.
- Для фоновых сервисов (`src/service/main.ts` -> `service/main.js`) и плагинов OpenCode (`src/plugin/index.ts` -> `plugin/index.js`) используется сборка `esm` под `node`.
- Запрашивать в `openchamber.contributes.capabilities` только те разрешения, которые реально используются кодом.

## Архитектура и структура каталогов

- `panel/` — точки входа UI, которые читает OpenChamber (`index.html`, `page.html`, `style.css`) и собранные IIFE-бандлы (`main.js`, `page.js`).
- `src/domain/` — чистая доменная модель и бизнес-правила Kanban-доски без зависимостей от DOM и `@openchamber/sdk`.
- `src/store/` — репозитории, сериализация и валидация данных поверх `host.storage`.
- `src/host/` — адаптеры интеграции с `HostClient` (`connectHost`, подписки на сессии/ворктри/проекты).
- `src/ui/` — UI-компоненты и рендеринг поверх `@openchamber/sdk/ui` и DOM.
- `src/panel.ts`, `src/page.ts` — композиционные точки входа для боковой панели и полноэкранной доски.
- `src/service/` *(опционально, по мере необходимости)* — исходники host-сервиса OpenChamber, собираются в `service/main.js`.
- `src/plugin/` *(опционально, по мере необходимости)* — исходники плагина OpenCode, собираются в `plugin/index.js`.
- `scripts/build.ts` — скрипт сборки всех целевых артефактов через `Bun.build`.
- `tests/` — модульные и контрактные тесты (`*.test.ts`).

## Процесс разработки (SuperSpec: OpenSpec + Superpowers)

- Схема OpenSpec по умолчанию: `superspec` (`openspec/config.yaml`), схема лежит в `openspec/schemas/superspec/`.
- Каждое изменение проходит фазы: brainstorm → proposal → design (опционально) → specs → tasks → plan → apply → verify → finalize → archive.
- Команды запускаются в агенте: `/opsx:new`, `/opsx:continue`, `/opsx:ff`, `/opsx:sff`, `/opsx:apply`, `/opsx:verify`, `/opsx:archive`.
- Для пошагового режима использовать `/opsx:new <имя>` и `/opsx:continue`; `/opsx:ff` — только для мелких понятных изменений.
- `/opsx:sff <цель>` ведёт изменение само: артефакты по одному, два независимых ревью и правка каждого артефакта, `tasks` ревьюится дважды, затем ветка `<имя>` без worktree, коммит спек, реализация на этой ветке, verify, слияние в главную ветку, sync, archive и финальный коммит. Push, MR и PR не делать. Скилл: `.agents/skills/openspec-sff/SKILL.md`.
- Чтобы пропустить SuperSpec для одного изменения: `/opsx:new <имя> --schema spec-driven`.
- `/opsx:apply` по схеме superspec идёт в изолированном git worktree. `/opsx:sff` worktree не создаёт.
- Живые спецификации проекта: `openspec/specs/`; активные изменения: `openspec/changes/`; архив: `openspec/changes/archive/`; цель доски: `openspec/goals/`.
- Перед `/opsx:apply` нужна пользовательская feature-ветка. `/opsx:sff` создаёт ветку сам.

## Общие правила

- Отвечать пользователю на русском языке, кратко и по делу.
- Комментарии в коде писать на английском языке.
- Никаких хардкодов: параметры выносить в типизированные контракты, настройки или хранилище.
- Не добавлять неявные значения по умолчанию и скрытые фолбэки без явного указания в спецификации.
- Не вводить лимиты (таймауты, квоты, количество повторов и т.п.) без явного одобрения пользователя.

## Git и качество кода

- Не коммитить без явной просьбы пользователя.
- Не добавлять в индекс файлы и директории, чьи имена начинаются с точки (`.cursor/`, `.agents/`, `.gitignore` и т.д.), если пользователь явно не назвал путь.
- Не создавать новую ветку для доработки, пока нет коммита всех изменений и не пройдены все тесты.
- Не ослаблять конфигурацию TypeScript / Biome и не подавлять предупреждения директивами игнорирования — при ошибках рефакторить код.
- Не использовать `--no-verify`.
