## ADDED Requirements

### Requirement: Emit failure after durable write does not fail apply

After a successful atomic catalog write, if `emit` of `kanban-flow.board-changed` throws, the service MUST log the error, MUST still return apply success for the durable write, and MUST still schedule a claim wake when the apply type requires it.

#### Scenario: Emit throw still returns apply success after durable write

- **WHEN** the catalog write succeeds and `emit` throws
- **THEN** the apply response is still success for the durable write, the error is logged, and a claim wake is still scheduled when the apply type requires it

### Requirement: Host waits do not hold global enqueue for the full RTT

Host-facing waits used by session start, session stop, last-reply, nudge send, and session status for the waiting-input/liveness poller MUST NOT hold the global board `enqueue` mutex for the duration of the network call. Board document mutations remain serialized under enqueue/mutex.

#### Scenario: Host start wait does not block other board enqueues for the whole RTT

- **WHEN** a dispatcher claim is awaiting `sessions.start`
- **THEN** another board’s apply can proceed without waiting for that start to finish

### Requirement: Optional hostCallTimeoutMs on host waits

When `hostCallTimeoutMs` is set to a positive integer, those host waits MUST fail with an explicit timeout error after that many milliseconds. When unset, they wait without a timeout.

#### Scenario: hostCallTimeoutMs aborts a hung host call

- **WHEN** `hostCallTimeoutMs` is `50` and the host status port never resolves
- **THEN** the wait rejects with an explicit timeout error and the poller continues

### Requirement: HTTP handle and JSON parse errors return 400/500

The HTTP server entry MUST wrap `JSON.parse` of the request body and `app.handle` in try/catch so throws become an HTTP error response instead of an unhandled rejection. Invalid JSON MUST return 400 with an explicit parse error message. Unexpected handler throws MUST return 500 without leaking stack traces to the client body beyond a short safe message.

#### Scenario: Invalid JSON body returns 400

- **WHEN** a client posts a non-JSON body to an apply route
- **THEN** the response is HTTP 400 and the process does not surface an unhandled rejection

#### Scenario: Handler throw returns 500

- **WHEN** `handle` throws after headers are writable
- **THEN** the response is HTTP 500 and the request completes

### Requirement: Board setting hostCallTimeoutMs and nudgeMaxAttempts wire

Settings apply MUST accept `hostCallTimeoutMs` and `nudgeMaxAttempts` as positive integers or null clear/default per `board-dispatcher` / `board-persistence`. Show/settings JSON MUST round-trip them.

#### Scenario: Patch hostCallTimeoutMs

- **WHEN** settings apply sets `hostCallTimeoutMs: 1000`
- **THEN** the stored board has `hostCallTimeoutMs: 1000`
