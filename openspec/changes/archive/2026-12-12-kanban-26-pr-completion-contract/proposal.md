## Why

Queue entry 26 needs an optional PR completion contract so `done` is refused unless required checks of a declared open pull request are green. Without a service-owned gate, agents and humans could mark work complete while CI is red or unread. HostClient and ServiceHost expose no PR APIs; this change adds the card fields, UI, rejection journal, and an injectable read port with an unavailable production adapter so the no-access path matches the queue.

## What Changes

**PR completion contract fields and UI**
- From: Cards have no PR contract; any allowed complete/move-to-`done` path succeeds without CI.
- To: Optional `prCompletionContract` — trimmed `owner/repo` (exactly two non-empty segments) **or** absolute `http:`/`https:` URL whose pathname matches `/{owner}/{repo}/pull/{positiveInt}` (GitHub-style path). Optional sticky `prBoundUrl` set only on first green success. Detail UI on panel and page (`data-testid="pr-completion-contract"`). Clear (`null`/blank) MUST clear both fields. Non-blank contract edits MUST NOT clear or change `prBoundUrl`. Edit validates shape only (not open/closed). `createCard` / `kanban_create` MUST NOT accept PR fields; set only via `updateCard` after create. Guest wire MUST NOT accept `prBoundUrl`.
- Reason: Queue §26 optional contract + re-complete binding.
- Impact: Additive fields; cards without a contract unchanged.

**Service gate before done**
- From: `completeCard` / `moveCard`→`done` write immediately (subject to existing domain gates). Living board-service: rejected applies MUST NOT write and MUST NOT emit.
- To: When an **existing** card has `prCompletionContract` and/or `prBoundUrl`, before a done write the service calls `PrCompletionChecksPort.readRequiredChecks` (under apply mutex). If neither field is set → skip port (local work). Port MUST map required-check states `missing`|`pending`|`failed`|`cancelled`|`stale`|`unread` (and any other non-success) → `rejected`; only unambiguous all-required success → `green`; closed/merged/not-open PR → `rejected` with reason, never bind (`inaccessible` only for no API/auth/read access). Green → one document write: done transition + if `prBoundUrl` already set leave it unchanged, else set to port `prUrl` (never done-without-bind or bind-without-done; never replace an existing bound URL). Rejected/inaccessible → **exception to no-write-on-400**: write journal `card.pr_completion_rejected` with non-empty `reason` and `checkLinks` (MAY be `[]` for inaccessible), emit `board-changed` once, return HTTP 400 with error body containing that `reason` (no board document in the 400 body); column unchanged; no bind. Production unavailable adapter always `inaccessible`. Domain preconditions (goal match, open parents, …) that fail before the port → ordinary no-write 400, no reject journal. Out of gate by design: `createCard` / `applySwarmTemplate` create-as-done (existing-card transitions only). No forge writes / no `sourceControl` / no invented GitHub client. Non-unavailable `repo` resolve: 0 open → `rejected` no-open; >1 → `rejected` ambiguous; never `inaccessible` for counts.
- Reason: Queue “before writing completion” + SDK has no PR read API + sticky re-complete.
- Impact: Additive; with a contract set, done is intentionally unreachable via unavailable adapter (queue no-access).

**Preserve lineage**
- From: update/complete preserve tenant / skills / model / modelProvider / goal*.
- To: Same on update / complete / reject-journal / bind paths; PR fields omit-when-unset; swarm template chain unbroken; `CardUpdatedField` grows for contract edits; show JSON includes PR keys only when set.
- Reason: Downstream of kanban-22..25.
- Impact: Non-breaking restatement.

## Capabilities

### New Capabilities

- `pr-completion-contract`: Card fields, shape validation, detail UI both surfaces, `PrCompletionChecksPort` + unavailable production adapter, service done-gate (conditional), rejection journal + timeline, sticky bind-on-first-green (never replace), clear clears bind, guest/plugin named 400 reason UX, zero `saveBoard(` retained.

### Modified Capabilities

- `card-editing`: `updateCard` accepts optional `prCompletionContract: string | null` only (not `prBoundUrl`); shape validation; clear clears bind; non-clear edit leaves bind; `CardUpdatedField` + lineage preserve.
- `board-persistence`: Serialize/parse PR fields; event `card.pr_completion_rejected` payload; domain helper `recordPrCompletionRejected`; timeline label.
- `board-service`: Inject port; gate `completeCard` and `moveCard`→`done` when contract/bound present; PR-reject write+emit+400 exception; wire `updateCard` for contract field.
- `card-move`: Raw `moveCard`→`done` subject to the same service PR gate when contract/bound present.
- `run-history`: `completeCard` subject to PR gate before run-close/done write.
- `agent-board-tools`: Plugin complete hits the same gate; show JSON surfaces contract/bound URL when set.
- `bulk-card-actions`: Bulk done remains sequential gated `completeCard` only (not `moveCard`).
- `live-board`: Detail chrome for contract field + CSS; both surfaces.
- `goal-loop`: Goal domain gate unchanged; PR I/O gate additional before done when port would run.
- `multi-board`: Applies remain `boardSlug`-scoped.
- `swarm-template`: Create-as-done root remains ungated; chain unbroken.

## Impact

- `src/domain` (fields, update, reject helper, events, CardUpdatedField), `src/store` (parse/serialize), `src/service` (port, gate, wiring), `src/ui` / `panel/style.css`, plugin show/complete error text, tests; rebuild panel/page/service/(plugin) bundles.
- Lineage: 11 sole writer, 15 multi-board, 22–24 preserve fields, 25 swarm ungated create-as-done.
- Non-goals: inventing GitHub clients; `sourceControl` role; push/merge/comments; new guest capabilities; hotspot (27).
