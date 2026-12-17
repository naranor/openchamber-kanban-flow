## Context

The extension is a rail panel and a full-screen page. Both are sandboxed iframes. They can call `HostClient`, including `host.storage` and `host.generate`. They cannot open a database or spawn a process.

An OpenCode plugin runs inside OpenCode with the user's rights. It cannot call `HostClient`. A host service runs as a local process. Its host API can start and inspect sessions and emit events to the panel. It has no storage method. It receives `OPENCHAMBER_SERVICE_DATA_DIR` for its own files.

`host.storage` allows 64 KiB per value and 2 MiB for the whole extension. That holds the early board. It does not hold attachment bytes, and it is invisible to the plugin.

The agreed product is one board model and 27 slices. Statuses are `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`.

This document is the architecture the slices must reach. It is not the spec of one implementation change. Each slice is a later OpenSpec change. Those changes follow this document and `queue.md`. They do not reopen the product shape.

## Goals / Non-Goals

**Goals:**

- One domain module owns statuses, links, blocks, runs, and handoff metadata. The panel, the page, the plugin, and the service apply that module. They do not each invent transitions.
- Slices 1–10 work with the page open and no plugin or service.
- From slice 11, a human on the board and an agent in a session mutate the same document, including when the panel is closed.
- Slice 18 adds dispatch policy to the service that already exists. It does not add a second store.
- Every slice is visible on both surfaces before the next slice starts.

**Non-Goals:**

- systemd cgroups, a SQLite file shared across machines, an unauthenticated REST API, and chat-platform subscriptions.
- Hermes fields `workflow_template_id` and `current_step_key`.
- The service pushing, merging, or otherwise writing to GitHub. The pull-request contract only reads check status.

## Decisions

### Domain module, two adapters

`src/domain` is pure TypeScript. It accepts a board document and a command and returns the next document plus events. It imports neither the DOM nor `@openchamber/sdk`.

`src/store` adapts that document to whichever writer the slice uses. `src/ui` renders the document with `@openchamber/sdk/ui`. `src/panel.ts` and `src/page.ts` both mount that UI. A slice is not done until both surfaces show it.

### Writer changes at slice 11

Slices 1–10 keep the document in `host.storage`. The open page is the only writer. One value is the board document. A second value is the event log. Commands that would exceed 64 KiB on either value fail with an explicit error. They do not drop events.

Slice 11 declares both `opencodePlugin` and `service`. The service loads the pure domain module and becomes the only writer. It stores one JSON document under `OPENCHAMBER_SERVICE_DATA_DIR`. That file is the board, not a private schema and not SQLite. The page sends commands with `host.serviceRequest`. The plugin sends the same commands to the service port OpenChamber injects. The service emits a change event so an open panel reloads.

This moves the `service` capability from slice 18 to slice 11. Slice 18 still adds the dispatcher behavior: claim `ready` by priority then age, concurrency caps, `scheduled_at`, retries, and park after the failure limit. The brainstorm placed the service at slice 18 because it treated the service as the dispatcher. The SDK gives the plugin no way to reach `host.storage`, so the process has to exist when the first agent tool exists.

### Sessions, model, and files

Slice 10 declares `sessions` and `prompt` and calls `startSession` for one `ready` card, in a worktree. The card stores the project id and the session id. Opening the card opens that session.

Slice 17 declares `model`. Specify, decompose, and the goal judge call `host.generate` from the open board. The service does not call a model. If no board surface is open, a judge request stays pending. It does not mark the card done and does not block it. Auto-decompose stays off until the user turns it on.

Slice 20 writes attachment bytes under the service data directory. The card stores the name and the path. Slice 26 reads pull-request checks from the service. It does not write to GitHub.

### Rules that stay in the domain

- A child of an open parent is `todo`. The last parent moving to `done` promotes the child to `ready`. Linking an open parent over a `ready` child demotes that child to `todo`.
- Complete and request-review fail while a direct parent is open. The error names those parents.
- Review is a status. Request-changes returns the card to the implementer and does not increment the block loop.
- The same block reason twice routes the card to `triage`.
- `archived` is a status and is hidden until the archive filter is on.

## Risks / Trade-offs

- [The board reaches 64 KiB before slice 11] → The store refuses the write with an explicit error. Slice 11 migrates the document out of `host.storage` before later slices add runs and attachments.
- [Two surfaces send commands at once] → Only the service applies commands after slice 11. The page renders the document the service returns.
- [The panel is closed during a goal judge] → The card stays in its current status with a pending judge event. The next open surface runs `host.generate`.
- [Slice 11 is larger than the original "tools only" slice] → The visible value is still the five agent tools. The service is the pipe those tools require, not a new user-facing feature.
- [The service data file is a single JSON document] → Readers load one document. Slice 18 does not split it into SQLite. If a later change needs queries the file cannot serve, that change introduces a new store on purpose.

## Migration Plan

Do not implement this change as a whole. Open one OpenSpec change per slice, in order, starting at `kanban-01-board-columns`. Each of those changes rebuilds `panel/main.js` and `panel/page.js` and updates the manifest only when that slice needs a new capability.

At slice 11 the service reads the `host.storage` document once, writes it under `OPENCHAMBER_SERVICE_DATA_DIR`, and serves that file from then on. The page stops writing `host.storage` for the board. If the service file is missing and storage is empty, the service starts an empty board. Rollback of slice 11 is removing `service` and `opencodePlugin` from the manifest. The storage document from slices 1–10 remains readable by the page.

No production data exists before the first install.

## Open Questions

None. The writer handoff at slice 11 is the resolution of the storage constraint. The 27 slices, the status set, and the excluded Hermes features stay as in the brainstorm. Implementation opens a new change per slice. It does not continue this change into specs.
