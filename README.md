# Kanban Flow

Kanban board for [OpenChamber](https://github.com/OpenChamber/openchamber). A rail panel and a full-screen page where people and agents share one queue: cards, sessions, and a parent/child gate the dispatcher actually enforces.

Use it when agent work has outgrown a chat thread. A thread remembers the last turn. This board remembers what is specified, what is waiting on children, what is running, and what is blocked.

![Kanban Flow board](docs/images/kanban-flow-gitlab.png)

## Quick start

OpenChamber `>= 2.8.0`.

1. **Settings → Extensions → Add**
2. Paste `https://github.com/naranor/openchamber-kanban-flow.git`
3. Open **Kanban Flow**.
4. For automatic mode, in the board header next to the board picker open **Board actions** → **Board settings** and press **Apply autonomy profile**.
5. Give the card a project and move it to **Ready**.

## Who it is for

Engineers who already run coding agents inside OpenChamber and need the work to survive the session that started it.

- One card is one unit of work, with a project and, when claimed, one session.
- Triage specifies and splits. It does not implement.
- A parent enters Ready only after every direct child is Done or Archived. Children start without waiting for the parent.
- Review, block, and complete are board actions, not a paragraph the model hopes you will notice.

## What you get

| Surface | Role |
| --- | --- |
| Rail panel | The board beside the session you are already in. |
| Full-screen page | The same board when you need the whole queue. |
| Host service | Claims eligible cards and keeps the dispatcher running. |
| OpenCode plugin | Board tools on the agent side: read, create, link, triage, complete. |

Columns, in order: **Triage**, **To Do**, **Ready**, **Running**, **Blocked**, **Review**, **Done**, **Archived**.

A card can carry a description, priority, comments, a project, a session, a completion summary, and parent links. The board is stored by the OpenChamber host. The guest UI renders it. It does not keep a second copy.

## How a card moves

1. **Triage.** The card is still an idea. A triage agent may clarify the title and description, then decompose it into children. That agent stops there.
2. **Children.** Parallel siblings sit under the same parent. Nest a card only when a later card consumes an earlier deliverable: the consumer is the parent, the producer is the child. The parent cannot enter Ready while a direct child is still open. A wrong edge in the other direction stalls the producer.
3. **Ready.** The dispatcher may start a session when you have set a concurrency cap and the card has a project. Unset cap means nothing starts.
4. **Running.** The worker does the card in front of it and finishes with complete, request review, or block.
5. **Review or Blocked.** Review policy is yours: human, auto-approve, or agent-review. A blocked card returns through resolve, not a silent move.
6. **Done.** The last open child closing can join its parent back to Ready. Archived cards leave the default view.

The worker does not see the parent session. Each child description has to stand alone.

## Install

OpenChamber `>= 2.8.0`. Development and bundling need Bun `>= 1.4.0`.

OpenChamber installs from a folder or a Git URL by copying the repository. It does not compile the extension. This repo already contains the built panel, service, and plugin bundles. Rebuild them before you publish a change (`bun run build`).

1. In OpenChamber, open **Settings → Extensions**.
2. **Add**, then paste the absolute path of this folder or its Git URL: `https://github.com/naranor/openchamber-kanban-flow.git`

The extension asks only for the host capabilities it uses: sessions, prompt, and model. It contributes a mobile-capable panel, a mobile-capable page, a host service that stays up, and an OpenCode plugin.

## Develop

```bash
bun install
bun run check
```

`bun run check` formats, lints, typechecks, tests, builds, and validates the OpenChamber manifest.

| Script | What it does |
| --- | --- |
| `bun run build` | Bundle the panel (browser IIFE), the host service, and the plugin. |
| `bun run typecheck` | `tsc --noEmit`, strict. |
| `bun run lint` | Biome, warnings are errors. |
| `bun run format` | Format with Biome. |
| `bun test` | Unit and contract tests (`bun:test`). |
| `bun run verify:manifest` | Check `package.json` and the built HTML/JS against `@openchamber/sdk`. |
| `bun run dev:board` | Local board dev server. |

Client bundles are IIFE because OpenChamber loads the panel and the page in a sandboxed frame without ES modules. The service and the plugin build as ESM for the host.

## Layout

```text
panel/          HTML the host loads, plus the built IIFE bundles
src/domain/     Kanban rules. No DOM, no SDK
src/store/      Serialization and validation over host storage
src/host/       HostClient adapters
src/ui/         Panel and page rendering
src/panel.ts    Rail entry
src/page.ts     Full-screen entry
src/service/    Dispatcher process (service/main.js)
src/plugin/     OpenCode plugin (plugin/index.js)
scripts/        Bun build
tests/          Unit and contract tests
```

Domain code stays free of the host so the rules can be tested without a browser.

## Autonomous mode

Nothing runs unattended because a field was left blank. You set each knob. An empty field keeps the specified off behavior.

| Field | When set | When unset |
| --- | --- | --- |
| `maxConcurrentRunning` | Dispatcher may start that many sessions. | Unset starts no sessions. |
| `defaultProjectId` | Ready cards without a project use this id. | The board supplies no project. |
| `reviewPolicy` | `auto-approve` or `agent-review`. | Unset stays human review. |
| `waitingInputPollSeconds` | Dispatcher ticks on this interval. | Unset means no periodic dispatcher tick. |
| `dispatchFailureLimit` | That many failures park the card. | Failures are not parked by count. |

**Apply autonomy profile** writes those four non-project fields from the profile you approved. It leaves `defaultProjectId` for the owner. Model-backed steps that need a project stay owner-driven until that field is set.

## License

MIT
