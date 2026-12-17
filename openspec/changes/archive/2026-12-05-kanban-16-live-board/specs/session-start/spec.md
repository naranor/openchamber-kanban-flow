## ADDED Requirements

### Requirement: Running detail shows live session projection

When `section.card-session` is open for a card with `columnId === 'running'`, it MUST show the same live session projection as the column tile (`activity`, optional `outcome`, loading, unavailable) from the `live-board` registry. Session terminal `outcome` MUST NOT complete, block, or otherwise mutate the card. Non-`running` cards with `assigneeSessionId` MUST keep the existing static prior-session presentation.

#### Scenario: Running detail follows host outcome without board mutate

- **WHEN** detail is open on a `running` card and the host reports `outcome: 'completed'`
- **THEN** the session section shows that outcome and no apply/command changes the card column

---

## MODIFIED Requirements

### Requirement: Host session adapter and SDK protocol validation

`src/host/sessions.ts` (re-exported through `src/host/index.ts`) MUST export `SESSION_PROVIDER_ID = 'kanban-flow'` (matching `package.json` `openchamber.id`), `HOST_IDENTITY_MAX = 1024` (local mirror of `@openchamber/sdk`'s internal 1024-char identity cap in `host.js` and `protocol.js`), `buildCardSessionUrl`, `StartSessionInput`, `StartedHostSession`, `validateStartSessionInput`, `startHostSession`, `openHostSession`, and a live-session subscribe helper used by `live-board` that performs one-shot `host.listSessions(projectId)` then `host.onSessions(projectId, listener)` and returns an unsubscribe. `StartSessionInput` MUST be `{ readonly providerId: string; readonly id: string; readonly title: string; readonly url: string; readonly text: string; readonly projectId: string }`. `StartedHostSession` MUST be `{ readonly sessionId: string; readonly worktree?: GuestWorktree; readonly warning?: string }` (using `@openchamber/sdk`'s `GuestWorktree`). `buildCardSessionUrl(cardId)` MUST return ``${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}`` (yielding ``${SESSION_PROVIDER_ID}://card/`` for blank input, which `validateStartSessionInput` rejects at check 2 before checking `url`). `src/host/sessions.ts` MUST be the ONLY module in `src/` permitted to reference `startSession`, `openSession`, `listSessions`, or `onSessions`, and `src/ui/boardReady.ts` MUST import session helpers directly from `../host/sessions.ts` (not `../host/index.ts`); `listProjects` and `listWorktrees` MUST remain absent from all `src/**/*.ts`.

`validateStartSessionInput(input): StartSessionRequest` MUST normalize `providerId = input.providerId.trim()`, `id = input.id.trim()`, `title = input.title.trim()`, `url = input.url.trim()`, and `text = input.text.trim()` (matching `@openchamber/sdk`'s `clampStartSessionRequest`, while checking raw `input.projectId` length against `HOST_IDENTITY_MAX` per `host.js` `requireIdentity`), using `@openchamber/sdk`'s exported `GUEST_ATTACH_ID_MAX`, `GUEST_ATTACH_TITLE_MAX`, `GUEST_ATTACH_URL_MAX`, and `GUEST_ATTACH_TEXT_MAX`, in exact order before calling `host.startSession`:
1. `providerId`: `!/^[a-z][a-z0-9-]*$/.test(providerId)` -> throw `Invalid session provider id`;
2. `id`: empty -> `Card id is required to start session`; length `> GUEST_ATTACH_ID_MAX` -> ``Card id exceeds OpenChamber limit (${id.length} / ${GUEST_ATTACH_ID_MAX} chars)``;
3. `title`: empty -> `Card title is required to start session`; length `> GUEST_ATTACH_TITLE_MAX` -> ``Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)``;
4. `url`: empty -> `Session url is required`; length `> GUEST_ATTACH_URL_MAX` -> ``Session url exceeds OpenChamber limit (${url.length} / ${GUEST_ATTACH_URL_MAX} chars)``;
5. `projectId`: `input.projectId.trim() === ''` -> `Project id is required`; `input.projectId.length > HOST_IDENTITY_MAX` -> ``Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)``;
6. `text`: empty -> `Prompt text is required`; length `> GUEST_ATTACH_TEXT_MAX` -> ``Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)``.
And return `{ providerId, id, title, url, text, projectId: input.projectId, worktree: true, navigation: 'preserve' }` so `@openchamber/sdk` never performs silent truncation or field substitution.

`startHostSession(host, input)` MUST validate via `validateStartSessionInput(input)`, call `host.startSession(request)` ONCE with zero automatic retry, and handle every `StartSessionResult`:
- when `result.sessionId === null`: throw an `Error` reporting `Worktree bootstrap failed` (for `'bootstrap-failed'`) or `Session creation failed` (for `'session-create-failed'`), naming `result.worktree.directory` and (when `result.worktree.branch.trim() !== ''`) `(branch ${result.worktree.branch})`, instructing inspection before starting again;
- when `typeof result.sessionId !== 'string' || result.sessionId.trim() === ''`: throw `Host returned an empty session id`;
- when `result.sessionId` is non-blank: return `{ sessionId: result.sessionId, ...(result.worktree === undefined ? {} : { worktree: result.worktree }), ...(warning === undefined ? {} : { warning }) }`, where `warning` is `undefined` only when `result.sent === 'sent' && result.linked !== false`, and otherwise equals ``Session ${result.sessionId} created (${parts.join('; ')})`` listing `initial prompt ${result.sent}` (when `result.sent !== 'sent'`) and/or `card link failed` (when `result.linked === false`).

`openHostSession(host, sessionId)` MUST reject blank (`sessionId.trim() === ''` -> `Session id is required`) or oversized (`sessionId.length > HOST_IDENTITY_MAX` -> ``Session id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)``) ids, and call `await host.openSession(sessionId)` once with zero automatic retry.

#### Scenario: SDK bounds validation rejects empty and oversized fields without calling host and matches manifest id

- **WHEN** `validateStartSessionInput` / `startHostSession` receives invalid `providerId`, whitespace `id`, oversized `id` (> 128), whitespace `title`, oversized `title` (> 200), whitespace `url`, oversized `url` (> 2000), blank `projectId`, oversized `projectId` (> 1024), whitespace `text`, or oversized `text` (> 16000), and when padded valid strings (`'  c1  '`) are validated alongside checking `SESSION_PROVIDER_ID` against `package.json` `openchamber.id`
- **THEN** each invalid input rejects in exact check order with the matching limit/validation error and zero `host.startSession` calls, padded valid inputs trim to pass without truncation, and `SESSION_PROVIDER_ID` equals `package.json` `openchamber.id` (`'kanban-flow'`)

#### Scenario: Oversize session prompt including parent handoff fails before host.startSession

- **WHEN** `buildSessionStartPrompt` produces `text` longer than `GUEST_ATTACH_TEXT_MAX` (for example because a parent handoff serializes to a large JSON block), and `onStartCardSession` Phase 1 runs `validateStartSessionInput`
- **THEN** Phase 1 rejects with ``Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)``, `host.startSession` is not called, and the card stays `ready` without a new open run attempt

#### Scenario: startHostSession handles sent, warnings, partial failure, and rejections without retry

- **WHEN** `host.startSession` resolves `{ sessionId: 'ses-1', sent: 'sent', linked: true }`, `{ sessionId: 'ses-2', sent: 'no-model', linked: false }`, `{ sessionId: null, sent: 'skipped', directory: '/wt/a', worktree: { directory: '/wt/a', name: 'a', branch: 'feat-a', status: 'ready' }, failure: 'bootstrap-failed' }`, `{ sessionId: null, sent: 'skipped', directory: '/wt/b', worktree: { directory: '/wt/b', name: 'b', branch: '', status: 'ready' }, failure: 'session-create-failed' }`, or rejects (`HostRequestError` or `'boom'`)
- **THEN** `'ses-1'` resolves `{ sessionId: 'ses-1' }` without warning, `'ses-2'` resolves `{ sessionId: 'ses-2', warning: 'Session ses-2 created (initial prompt no-model; card link failed)' }`, partial failures throw `'Worktree bootstrap failed; worktree retained at /wt/a (branch feat-a). Inspect before starting again.'` and `'Session creation failed; worktree retained at /wt/b. Inspect before starting again.'`, and rejections propagate with `host.startSession` called exactly once per invocation

#### Scenario: openHostSession validates sessionId and invokes host.openSession once

- **WHEN** `openHostSession` runs with `'   '`, `'x'.repeat(1025)`, and `'ses-1'` (including when `host.openSession` rejects)
- **THEN** invalid ids throw before calling `host.openSession`, `'ses-1'` calls `host.openSession('ses-1')` once with zero retries, and host errors propagate unchanged

#### Scenario: Live subscribe helper lists once then pushes

- **WHEN** the sessions subscribe helper opens for project `p1`
- **THEN** it calls `host.listSessions('p1')` once, then `host.onSessions('p1', listener)`, and the returned unsubscribe stops the push subscription
