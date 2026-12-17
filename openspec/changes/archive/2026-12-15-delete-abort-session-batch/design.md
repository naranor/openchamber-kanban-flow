## Context

`deleteCard` is domain-pure and replaces the event journal. The service applies it, may wake `claim+stale`, and never stops the host session. Bulk delete runs N applies in `tasks` order; each wake can claim a surviving Ready card while the rest of the selection is still present. `sessions.start` runs outside the catalog mutex; between prepare and commit another delete can remove the card → race-skip leaves an orphan session (`MUST NOT call sessions.stop` today).

Host SDK already exposes `sessions.stop(sessionId)`.

## Decisions

1. **Service-owned stop.** Domain still never imports host APIs. After a successful catalog write for `deleteCard` or `deleteCards`, the service collects `assigneeSessionId` values from the pre-mutate cards being removed and calls `sessions.stop` for each distinct id. Failures are logged without session content; HTTP success of delete is unchanged. Missing `sessionControl` / stop port: skip stop and log once that stop was unavailable.

2. **Extend `ServiceSessionControl` with `stop`.** Wire `createHostSessionControl` to `host.sessions.stop`. Keep lastReply/send as they are. Inject the same control into the dispatcher race-skip path (pass stop into commit helper or call from `executeDispatcherPass` when `raceSkipped`).

3. **Race-skip stops the orphan.** When `commitClaimAfterStart` returns `raceSkipped: true`, the service MUST best-effort `sessions.stop(started.sessionId)` and keep the existing orphan log line. This overrides the prior “MUST NOT call sessions.stop” on that path.

4. **`deleteCards` batch command (option 2A).**  
   - Wire: `{ type: 'deleteCards', input: { ids: string[] } }` — guest must not send `nowIso`; empty `ids` rejected as invalid wire; duplicate ids collapsed preserving first occurrence order; any id missing from the board → fail entire command with `Card not found: <id>` and no write.  
   - Domain: one function that removes the whole set. Among selected ids, process in **descendants-before-ancestors** order (child before parent when both selected). Unselected cards keep current delete cascade rules (todo→ready when remaining parents are closed). One journal prune covering all deleted ids (same replace semantics as single delete).  
   - Service: one `enqueue`, one write, one emit, one `wakeModeAfterApply('deleteCards', …)` using the same readyEligible/runningCount predicate as `deleteCard`. Attachment GC over the union of pre-mutate attachments of all deleted cards. Then stop all collected session ids.

5. **Bulk UI.** After confirm, one `deleteCards` with frozen target ids (same freeze/visibility rules). Partial failure is all-or-nothing at the service (no half-applied batch). If the apply fails, bulk failure list gets one entry for the batch (message from the service); no per-id fake successes.

6. **Single-card path.** Detail/UI `deleteCard` unchanged at the wire type; service adds stop after persist. Agents keep using `deleteCard` or may use `deleteCards` via generic apply; no new plugin tool.

## Risks / Trade-offs

- Stopping a session the user still wanted (deleted by mistake) is intentional: card is gone.  
- Best-effort stop can fail while the card is already deleted — documented; no retry loop/limit invented.  
- Batched delete is atomic: one bad id fails the whole selection (clearer than half-deleted boards mid-claim).
