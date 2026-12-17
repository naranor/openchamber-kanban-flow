# Индекс уроков самообучения (`openchamber-kanban-flow`)

Реестр подтверждённых уроков репозитория. На фазе **Recall** сначала читай эту таблицу и открывай только релевантные файлы `lessons/<slug>.md`. Шаблон нового урока: [lessons/_TEMPLATE.md](lessons/_TEMPLATE.md) (служебный шаблон, не урок).

Слои: `domain` · `store` · `host` · `service` · `plugin` · `ui` · `build-and-tests` · `tooling-and-workflow`.

| Урок | Слой | Краткая суть (антипаттерн → правильный подход) | Когда открывать |
|---|---|---|---|
| [plugin-guest-data-listen-discovery.md](lessons/plugin-guest-data-listen-discovery.md) | plugin | Только `OPENCHAMBER_SERVICE_DATA_DIR` в OpenCode plugin → fallback на `guest-data/<id>/listen.json` | Tools: `DATA_DIR is required` / install без env |
| [service-triage-clarify-no-stop.md](lessons/service-triage-clarify-no-stop.md) | service | stop/leave на clarify → interrupt и ложный ToDo; stop+leave только на decompose; авария остаётся в triage | `kanban_clarify` interrupted / карточка в ToDo после краша |
| [domain-uniform-parent-child-no-open-parent-start.md](lessons/domain-uniform-parent-child-no-open-parent-start.md) | domain | open-parent start/claim/demote/cascade → deadlock с unfinished-children Ready; статус parent не гейтит child | parent/child Ready, decompose parallel start, `blockingOpenParentsOf` |
