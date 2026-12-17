## Context

Slices 1–25 deliver the sole-writer host service, multi-board, dependencies, dispatcher, tenant/pin/goal fields, and swarm template. Cards still have no pull-request completion contract. Queue §26 and locked `brainstorm.md` / `proposal.md` require an optional contract and a service-owned gate before any existing-card transition into `done`.

**SDK fact (inspected `@openchamber/sdk` living types):** `HostClient` and `ServiceHost` expose **no** PR / required-check read APIs. `createSourceControlForge` outbound is **only** for extensions that contribute the `sourceControl` provider role. This board service MUST NOT declare that role or invent GitHub HTTP clients. Goals “slice 26 reads … from the service” means the **gate owns the read**, implemented as an injectable port; production ships an unavailable adapter (always `inaccessible`), matching queue “no access → reject”.

Constraints: zero guest `saveBoard` for board mutations; single service write helper + mutex; wire omits guest `id`/`nowIso`; required `boardSlug`; no hardcodes / implicit defaults / new limits; foreign dirty never staged; preserve `tenant`, `skills`, `model`, `modelProvider`, `goal*`; swarm create-as-done ungated.

Living `APPLY_TYPES` length **35**. Living board-service: rejected applies MUST NOT write/emit — this slice carves an **explicit exception** for the PR-reject journal path only.

## Goals / Non-Goals

**Goals:**

- Optional `prCompletionContract` / sticky `prBoundUrl` on `TaskCard` with store round-trip and detail edit on panel and page.
- Service gate on `completeCard` and `moveCard`→`done` when contract and/or bound URL present.
- `PrCompletionChecksPort` **required** on service options + production unavailable adapter + test fakes (no in-app `??` fallback).
- Reject path: journal `card.pr_completion_rejected` + emit + HTTP 400 with reason; column unchanged; no bind.
- Green path: atomic done write; bind on first green only; never replace bound URL.
- Plugin show/complete error awareness; both surfaces; zero `saveBoard(` retained.

**Non-Goals:**

- Invented GitHub/HTTP clients; `sourceControl` role; push/merge/PR comments.
- Guest/`createCard` setting of PR fields; guest-writable `prBoundUrl`.
- Gating `createCard` / swarm create-as-done.
- New guest capabilities or invented check timeouts/limits.
- Hotspot (27).

## Decisions

### 1. Port, not forge client

```ts
// src/service/prCompletionChecks.ts
export type PrCheckLink = {
  readonly name: string;
  readonly url: string;
  readonly state: string;
};

export type PrChecksRead =
  | { readonly status: 'green'; readonly prUrl: string }
  | {
      readonly status: 'rejected';
      readonly reason: string;
      readonly checkLinks: readonly PrCheckLink[];
    }
  | {
      readonly status: 'inaccessible';
      readonly reason: string;
      readonly checkLinks: readonly PrCheckLink[];
    };

export type PrChecksQuery =
  | { readonly kind: 'bound-url'; readonly url: string }
  | { readonly kind: 'contract-url'; readonly url: string }
  | { readonly kind: 'repo'; readonly owner: string; readonly repo: string };

export interface PrCompletionChecksPort {
  readRequiredChecks(query: PrChecksQuery): Promise<PrChecksRead>;
}
```

**Adapter rules (locked):**

- Required-check states `missing` | `pending` | `failed` | `cancelled` | `stale` | `unread`, and any other non-success → `rejected` with **non-empty** `checkLinks` when individual checks are known; if the adapter knows the PR is not green but cannot list links, `checkLinks` MAY be `[]` only when also returning `inaccessible`.
- Only unambiguous all-required success → `green`.
- Closed / merged / not-open PR → **`rejected`** with reason (never `green`, never bind). `inaccessible` is only for no API/auth/read access.
- `kind: 'repo'`: 0 open → `rejected` reason `No open pull request for owner/repo`; >1 open → `rejected` reason `Ambiguous open pull requests for owner/repo`; never `inaccessible` for counts.
- `green.prUrl` MUST be a non-empty absolute `http:`/`https:` URL whose pathname matches the same PR path rule as edit validation; otherwise the service treats the read as `inaccessible` (journal + 400), no done, no bind.
- Port throw or non-conforming return → same as `inaccessible` with reason `Pull request checks are inaccessible`; unavailable adapter never throws.
- `createUnavailablePrCompletionChecksPort()` → always `{ status: 'inaccessible', reason: 'Pull request checks are inaccessible', checkLinks: [] }`.
- `ServiceAppOptions.prCompletionChecks: PrCompletionChecksPort` is **required**. `main.ts` passes the unavailable port. Tests pass fakes. **No** `?? unavailable` inside `createServiceApp`.

### 2. Card fields and update wire

- `TaskCard.prCompletionContract?: string`, `TaskCard.prBoundUrl?: string` (omit-when-unset).
- Canonical order after goal hashes: `…, goalContinueFailedReplyHash, prCompletionContract, prBoundUrl`.
- `UpdateCardInput.prCompletionContract?: string | null` only. Guest/apply wire MUST NOT include `prBoundUrl`.
- `createCard` / plugin create: if `prCompletionContract` or `prBoundUrl` present on wire → **400** `Invalid apply wire`, no write.
- `updateCard` wire: if `prBoundUrl` key present → **400** `Invalid apply wire`. `prCompletionContract` when present MUST be `string | null` (same style as tenant); wireCommand MUST spread it into domain input (living pattern for tenant/skills).
- Shape validation (domain on update when key present):
  - Key **absent** → leave both PR fields unchanged.
  - `null` / `''` / whitespace → omit both contract and `prBoundUrl`.
  - Trimmed `owner/repo`: exactly two non-empty segments; no `#`; no `/pull/`.
  - Absolute URL: parse with `URL`; scheme `http:` or `https:`; match **pathname only** after stripping one trailing `/` against `^/[^/]+/[^/]+/pull/[1-9][0-9]*$`; search/hash ignored.
  - Other → error `Invalid pull request completion contract`, no write.
- Non-blank contract change MUST NOT clear or alter existing `prBoundUrl`.
- `CardUpdatedField` adds `'prCompletionContract'`.

### 3. Gate placement and algorithm (single locked flow)

Inside the apply mutex, for `completeCard` or (`moveCard` with `columnId === 'done'`):

1. Wire validation (existing).
2. Load card; missing → existing 404; no port.
3. `completeCard` with blank summary → existing error; no port.
4. Raw `moveCard`→`done` when `card.columnId === 'done'` → existing domain error (`Card already in column: done`); no port; no PR journal. (`completeCard` may re-enter done and stays gated.)
5. Run shared domain eligibility predicates used for done (open parents; goal match when `goal === true`) — on failure ordinary 400 with existing messages; no port; no PR journal.
6. If neither `prCompletionContract` nor `prBoundUrl` → skip port; normal apply.
7. Build query: `prBoundUrl` → `bound-url`; else URL-shaped contract → `contract-url`; else `repo`.
8. `await options.prCompletionChecks.readRequiredChecks(query)` (catch → inaccessible reason above).
9. Validate `green.prUrl` shape; fail → inaccessible path.
10. `green` → `applyBoardCommand` for the done transition; then in-memory: if card lacks `prBoundUrl`, set to `prUrl`; if present, leave unchanged. Single write helper + one emit.
11. `rejected` / `inaccessible` → `recordPrCompletionRejected` only; single write + one emit; return **400** `{ error: reason }`. **Exception** to living “rejected applies MUST NOT write/emit” — delta `board-service` MUST name this carve-out for PR-reject only.
12. Delete the old “port-then-domain on green only” escape hatch — this list is the only order.

Bulk done remains sequential `completeCard`. **Out of gate:** `createCard` with `columnId: 'done'` (including swarm chain steps).

### 4. Binding

Service post-processes the successful done board in memory before the single write (Decision 3 step 10). No extra APPLY type. Guest cannot set bind.

### 5. Journal

Internal `BoardCommand` `{ type: 'recordPrCompletionRejected', input: { cardId, reason, checkLinks, nowIso } }` applied via `applyBoardCommand` → `BoardCommandResult` (not a bare `→ BoardState` helper; not in guest `APPLY_TYPES`).

Event kind `card.pr_completion_rejected` payload `{ cardId, reason, checkLinks, timestamp }`.  
Journal does not store a separate `prUrl` field.  
Timeline label includes reason. Parse/serialize reject malformed payloads.

### 6. UI / plugin / show JSON

- Detail both surfaces: `data-testid="pr-completion-contract"`; read-only bound URL when set; save via `updateCard`.
- Complete/move error shows HTTP 400 `error` string; keep draft summary.
- Plugin `kanban_complete` returns the same reason text.
- `GET /v1/cards/:id` and plugin show MUST include `prCompletionContract` / `prBoundUrl` only when set.
- CSS `.pr-completion-contract*` in `panel/style.css`.
- `boardReady.ts` retains zero `saveBoard(`.

### 7. Manifest / wakes / APPLY_TYPES

- No new capabilities; no `sourceControl`.
- No new guest APPLY types.
- Successful done wake unchanged; reject-journal write does not claim; emit required for timeline.

### 8. Alternatives considered

- Guest HostClient check read → rejected (no API; closed panel).
- Forge outbound / invented GitHub client → rejected.
- Bind on reject → rejected; bind only first green.
- HTTP 200 success envelope for reject → rejected; 400 + journal carve-out chosen.
- Optional port with in-app fallback → rejected (no implicit defaults).

## Risks / Trade-offs

- [Production unavailable adapter] → Cards with a contract cannot reach `done` until a real adapter exists; matches queue no-access; reason string locked above.
- [board-service 400+write exception] → Specs MUST carve out only PR-reject; other rejects stay no-write.
- [Mutex held during port await] → Unavailable adapter is local; future network adapter may lengthen lock — later change if needed.
- [URL shape is GitHub-style path] → Other forge URL shapes fail edit validation; locked for testability.
- [owner/repo ambiguity] → Non-unavailable adapters reject 0/>1; production never resolves.

## Migration Plan

No data migration. Boards without PR keys load unchanged. Rebuild panel, page, service, plugin. Rollback: living parse drops unknown task keys; gate absent → prior complete behavior.

## Open Questions

None. Single gate order, required port injection, locked inaccessible reason string, green.prUrl validation, update key-absent semantics, create/forbidden-key 400, closed→rejected, journal without optional prUrl, and show JSON omit-when-unset are locked above.
