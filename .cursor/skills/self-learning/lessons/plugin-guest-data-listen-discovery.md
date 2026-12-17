# Plugin discovers listen.json via guest-data, not only env

- **Слой:** `plugin`
- **Триггер / Контекст:** OpenCode plugin tools return `OPENCHAMBER_SERVICE_DATA_DIR is required`, or board tools fail after a clean extension install with no manual env

## Как не надо делать

Rely only on `process.env.OPENCHAMBER_SERVICE_DATA_DIR` inside `contributes.opencodePlugin`. That env is injected into the **guest service** process, not into OpenCode’s plugin process, so tools always fail for end users who never export it.

## Как надо делать

Resolve the data dir in order: (1) non-blank `OPENCHAMBER_SERVICE_DATA_DIR` when set; (2) else `$OPENCHAMBER_DATA_DIR/guest-data/<extension-id>/listen.json` or `<homedir>/.config/openchamber/guest-data/<extension-id>/listen.json` when that file exists. Read port/token from that host-created `listen.json` only — never invent them. For `kanban_decompose`, accept `children` without `links` and synthesize `{ childIndex, parentCardId: cardId }` per child.

## Почему

OpenChamber stores each extension’s service folder at `guest-data/<id>/` and writes `listen.json` there on listen. The OpenCode plugin runs in a different process and must discover that host file. Requiring a user-set env breaks “works after install”.

## Чем проверено

`bun test tests/plugin.test.ts` and `bun run check` after guest-data fallback + children-without-links synthesis.
