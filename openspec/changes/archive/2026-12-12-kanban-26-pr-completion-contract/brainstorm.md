## Design Summary

Slice 26 (`kanban-26-pr-completion-contract`) adds an **optional pull-request completion contract** on a card. Empty contract = local work; `done` / `completeCard` behave as today. When the contract is set, the **host service** (sole writer since slice 11) **reads required checks** for that PR **before** any document write that would place an **existing** card in `done`. All required checks green → proceed with the existing complete/move-to-done path and bind `prBoundUrl` in the **same** atomic document write. Missing, pending, failed, cancelled, stale, or unread required checks → **reject**: card column unchanged; reason + check links append as a journal event; guest sees a named apply error. No access to checks → same rejection. Re-complete **must not** replace an already-bound PR URL with another. Service **only reads** status; never push, merge, or comment on the forge.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 26. Goals `design.md` / brainstorm: PR contract reads checks from the service; does not write to GitHub; guest mutations only via `host.serviceRequest` (`boardReady` retains zero `saveBoard(`). Preserve tenant / skills / model / goal runtime keys from slices 22–24; do not break swarm template create/chain (kanban-25).

**SDK / host inspection (locked fact, do not invent clients):**

| Surface | PR / required-check APIs |
|---------|--------------------------|
| `HostClient` (`@openchamber/sdk` `host.d.ts`) | **None.** No GitHub, pull-request, or CI methods. |
| `ServiceHost` (`service-host.d.ts`) | **None** among `sessions.*`, `emit`, `readSettings`, `needsConfiguration`, `setMark`, `setInstructions`. |
| Source-control outbound (`createSourceControlForge`) | Exists **only** for extensions that contribute the **`sourceControl` provider role**. This board extension is not a forge provider and **MUST NOT** declare that role or call forge outbound. |
| Conceptual shape elsewhere in SDK | Forge *providers* answer OpenChamber with `changeRequestStatus.ci.summary.state` and related DTOs — that is the **provider → host** direction, not a board-service read API. |

Therefore this slice defines an explicit **service-side port** `PrCompletionChecksPort`. Production wires an **unavailable** adapter that always reports `inaccessible` (queue: no access → reject). Tests inject fakes. Goals phrasing “slice 26 reads … from the service” means the **gate is service-owned**, not that this slice ships a live forge client. Until OpenChamber exposes a first-party read API for ordinary services, any set contract makes `done` unreachable via the unavailable adapter — that matches queue “no access”. A future change may rewire the adapter; this slice does **not** invent HTTP/GitHub clients or tokens.

**Queue §26 interpretation (locked without editing queue.md):**

| Queue phrase | Locked meaning |
|--------------|----------------|
| Optional contract: `owner/repo` OR exact URL of an already-open PR | Card field `prCompletionContract?: string` (omit when unset/blank). After trim: either repo shorthand `owner/repo` (exactly two non-empty `/`-separated segments, no `#`, no `/pull/`) **or** an absolute `http:`/`https:` URL whose path shape identifies a PR (edit validates **shape only**). Open/closed is **not** checked on edit. Other shapes rejected on edit with a named validation error (card unchanged). Empty / whitespace → omit field (local work). |
| Empty = local work, complete as before | No `prCompletionContract` and no `prBoundUrl` → no port call; existing complete / move-to-`done` paths unchanged. |
| `done` BEFORE writing completion reads required checks | Service gate on applies that move an **existing** card into `done`: `completeCard`, and `moveCard` with `columnId: 'done'`. Bulk UI already fans out to those commands — there is no separate bulk apply type. **Out of gate:** `createCard` with `columnId: 'done'` (including swarm root in `applyBoardCommandChain`). Gate runs **before** the done-mutating `applyBoardCommand` write. Domain stays pure (no I/O). |
| Green required checks allow complete | Port returns `status: 'green'` with `prUrl` → apply proceeds in the **same** atomic document write as the done transition: if `prBoundUrl` already set, leave it unchanged (never replace); else set it to `prUrl`. Never done-without-bind on first green, never bind-without-done. |
| Missing/pending/failed/cancelled/stale/unread → reject; stay; reason + links in event | Port returns `status: 'rejected'` with `reason` + `checkLinks` → write **only** journal via domain helper `recordPrCompletionRejected` (column unchanged); emit `board-changed`; return **HTTP 400** with the same `reason` string (guest/plugin show it; draft completion summary kept in the UI). |
| Re-complete does not replace already-bound URL | Once `prBoundUrl` is set (only on green success), every subsequent gate uses **only** that URL (`kind: 'bound-url'`), even if `prCompletionContract` text differs. Editing contract text MUST NOT clear or change `prBoundUrl`. Clearing contract (`null` / blank on update) **MUST** clear both `prCompletionContract` and `prBoundUrl`. |
| Service only reads; no push/merge/GitHub comments | Port methods are read-only. No mutation APIs. |
| No access to checks = same rejection | Port returns `status: 'inaccessible'` with non-empty `reason` and `checkLinks` that **MAY be `[]`** → same reject path (journal + 400); card not in `done`. Production unavailable adapter always returns this when called. |

**Intentional product clarifications:**

1. **Fields (canonical order after goal hashes)**  
   - `prCompletionContract?: string` — user-facing declaration.  
   - `prBoundUrl?: string` — absolute URL bound only after a green gate + successful done write.  
   - Omit-when-unset. Preserve tenant / skills / model / modelProvider / goal* keys on every update path. No swarm keys on `TaskCard` (swarm is a template action, not card fields).

2. **Human edit**  
   - Detail UI on panel and page: input for contract (`data-testid="pr-completion-contract"`), show bound URL when present (read-only).  
   - Saved via existing `updateCard` (extend input with optional `prCompletionContract: string | null`). `null` or blank **MUST** clear contract and `prBoundUrl`. Non-blank invalid **shape** → reject, no write. Bound URL is never set by the guest directly.  
   - `boardReady.ts` retains zero `saveBoard(`; contract save only via service `updateCard` apply.

3. **Port contract (`PrCompletionChecksPort`)**  
   ```ts
   type PrCheckLink = { readonly name: string; readonly url: string; readonly state: string };
   type PrChecksRead =
     | { readonly status: 'green'; readonly prUrl: string }
     | { readonly status: 'rejected'; readonly reason: string; readonly checkLinks: readonly PrCheckLink[] }
     | { readonly status: 'inaccessible'; readonly reason: string; readonly checkLinks: readonly PrCheckLink[] };

   type PrChecksQuery =
     | { readonly kind: 'bound-url'; readonly url: string }
     | { readonly kind: 'contract-url'; readonly url: string }
     | { readonly kind: 'repo'; readonly owner: string; readonly repo: string };

   interface PrCompletionChecksPort {
     readRequiredChecks(query: PrChecksQuery): Promise<PrChecksRead>;
   }
   ```  
   - `bound-url` / `contract-url`: read that PR’s **required** checks only.  
   - Non-success required-check states the port MUST map to `rejected` (closed set for fakes/adapters): `missing`, `pending`, `failed`, `cancelled`, `stale`, `unread`, plus any other non-success state → `rejected`. Only unambiguous success → `green`.  
   - `repo` (fake / future real adapter): resolve exactly one open PR for `owner/repo`. **0** open → `rejected` with reason naming no open PR. **>1** open → `rejected` with reason naming ambiguous open PRs. Count ambiguity is never `inaccessible`. Production unavailable adapter **never** resolves repos — it always returns `inaccessible` when called.  
   - **Forbidden:** raw `fetch` to GitHub, invented tokens, declaring `sourceControl` on this extension, using forge outbound from the board service.

4. **Gate algorithm (service, under mutex, before done write)**  
   For `completeCard` or `moveCard`→`done` on an existing card:  
   1. Load card. If no `prCompletionContract` and no `prBoundUrl` → skip gate (local work).  
   2. Build query: if `prBoundUrl` → `bound-url`; else if contract is URL shape → `contract-url`; else parse `owner/repo` → `repo`.  
   3. `await port.readRequiredChecks(query)`.  
   4. `green` → apply done command in **one** atomic document write: if `prBoundUrl` already set leave it unchanged, else set to `prUrl`; emit as today.  
   5. `rejected` / `inaccessible` → apply domain helper `recordPrCompletionRejected` only (journal; **no** column change; **no** `prBoundUrl` bind); emit `board-changed`; return **HTTP 400** with `reason` (panel/page complete/move error UI; plugin `kanban_complete` returns the same text; keep draft summary in the form).

5. **Journal**  
   - Internal `BoardCommand` `recordPrCompletionRejected` (not a guest APPLY type): appends `card.pr_completion_rejected` with `{ cardId, reason, checkLinks, timestamp }` (`checkLinks` may be `[]` for inaccessible only). No `prUrl` in the event payload.  
   - Applied via `applyBoardCommand` → `BoardCommandResult`; same seq / single-write helper / emit path as other applies.  
   - Timeline label includes reason.  
   - `deleteCard` follows existing per-card event rules.

6. **Agent / plugin**  
   - Completes and moves to done go through the same service gate.  
   - Show contract + bound URL when present. No new agent tool required by queue §26.

7. **Multi-board / dispatcher / goal**  
   - Per-card on the board being applied; no cross-board.  
   - Dispatcher does not auto-complete; no new wake matrix entries required for reject-only writes beyond existing emit.  
   - Goal match gate (slice 24) remains a domain precondition; PR port gate is an additional service I/O precondition before a done write.

8. **Manifest**  
   - No new guest capabilities. No `sourceControl`. No invented integration settings for GitHub tokens in this slice.

9. **Non-goals**  
   - Invented GitHub/HTTP clients; forge provider role; push/merge/PR comments; auto-creating PRs; polling UI; invented check timeouts/limits; changing goal/tenant/pin semantics; breaking swarm chain; guest `saveBoard`; hotspot (27).

10. **Acceptance tests (locked expectations)**  
    - Empty contract → complete/move-to-done unchanged (fake port never called).  
    - Contract set + port `green` → card `done`; first green sets `prBoundUrl` in same write; later green keeps existing bind; no rejection event.  
    - Contract set + port `rejected` / `inaccessible` → status unchanged; `card.pr_completion_rejected` with non-empty reason; `checkLinks` may be `[]` when inaccessible; HTTP 400 with that reason; production unavailable adapter covered.  
    - After green bind, second complete with different contract text still queries bound URL only.  
    - Clear contract **MUST** clear bound URL.  
    - Invalid contract **shape** on update rejected; open/closed not validated on edit.  
    - `createCard`/`applySwarmTemplate` create-as-done is not gated.  
    - Tenant / skills / model / goal fields preserved across update/complete paths.  
    - Panel + page both expose `data-testid="pr-completion-contract"`.  
    - `boardReady.ts` retains zero `saveBoard(`.  
    - `bun test` and `bun run check` green.

## Alternatives Considered

### Alternative A: Guest reads checks via HostClient then applies

- **Approach**: Open board calls a host PR API, then posts `completeCard` only when green.
- **Pros**: Keeps I/O out of service.
- **Cons**: `HostClient` has no PR API; plugin/agent completes with panel closed would skip the gate; contradicts goals “slice 26 reads from the service”.
- **Why not chosen**: Platform gap + sole-writer / closed-panel completeness.

### Alternative B: Declare `sourceControl` / invent GitHub HTTP from the board service

- **Approach**: Use `createSourceControlForge` outbound or hard-code GitHub REST with a token from settings.
- **Pros**: Real check reads today.
- **Cons**: Misuses forge-provider role; invents network client and secrets; violates “do not invent GitHub clients”; board is not a forge.
- **Why not chosen**: Explicitly forbidden by SDK role model and this change’s hard rules.

### Alternative C: Service port + unavailable production adapter (chosen)

- **Approach**: Inject `PrCompletionChecksPort`; gate `completeCard` / `moveCard`→`done` in the service; production unavailable adapter → inaccessible rejection; tests use fakes; record SDK gap in design.
- **Pros**: Matches queue (service reads; no access rejects); testable; no invented forge client; ready to rewire when host gains a read API.
- **Cons**: Real installs with a contract set cannot complete until a real adapter exists (intentional per queue no-access).
- **Why it won**: Only approach that respects the platform surface, sole writer, and queue’s no-access rule without lying about GitHub access.

## Agreed Approach

Alternative C. Optional card fields + UI; service-side read gate before done writes on existing cards; explicit port with unavailable production wiring; rejection journal + HTTP 400; URL binding only on green, sticky across re-complete; clear contract clears bind; no forge writes; preserve lineage fields from 22–24; leave swarm create-as-done ungated.

## Key Decisions

- Fields: `prCompletionContract`, `prBoundUrl` (omit-when-unset); bind **only** on first green + atomic done write; later green never replaces bind.
- Absolute URL shape for edit: pathname `/{owner}/{repo}/pull/{positiveInt}`.
- `createCard` MUST NOT accept PR fields; set via `updateCard` only.
- Closed/not-open PR at gate → rejected/inaccessible; never bind.
- PR-reject path is an explicit exception to board-service no-write-on-400 (journal + emit + 400).
- Contract forms: trimmed `owner/repo` **or** absolute URL **shape**; open state checked only at gate.
- Gate: `completeCard` and `moveCard`→`done` only; not `createCard` / swarm root.
- Port: `PrCompletionChecksPort.readRequiredChecks`; production = unavailable/`inaccessible` with empty links allowed; tests inject fakes.
- Repo resolve (non-unavailable adapters): 0 → rejected no-open; >1 → rejected ambiguous; never inaccessible for counts.
- Reject wire: journal write + emit + **HTTP 400** with reason; no `prBoundUrl` on reject.
- No `sourceControl` capability; no invented GitHub client.
- Event: `card.pr_completion_rejected` via service-internal domain helper (not a guest APPLY type).
- Clear contract **MUST** clear bound URL.
- Preserve tenant / skills / model / goal*; do not break swarm template.
- Both surfaces; zero `saveBoard(` in `boardReady`; rebuild bundles.

## Open Questions

None. Bind-on-green-only, HTTP 400 reject wire, repo 0/>1 → rejected (not inaccessible), edit shape-only validation, create-as-done exclusion, empty links on inaccessible, and atomic done+bind write are locked above.
