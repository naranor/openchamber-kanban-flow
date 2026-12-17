## ADDED Requirements

### Requirement: Origin turns are sent once per event

After a catalog write that changes a board, and once after the catalog is loaded, the service MUST run origin delivery for each board. A subscription root that receives `card.completed` MUST produce one `sessions.send` to that subscription's `originSessionId`. The same transition's `card.moved` event with `toColumnId` `done` for that card MUST be claimed and MUST NOT produce a second send. A subscription root that receives `card.moved` to `done` without a `card.completed` for that card MUST produce one send. A `card.blocked` or `card.awaiting_input` event whose card is the root or a transitive child via `parentIds` MUST produce one send. Child `card.completed` MUST NOT send. The service MUST append each claimed `seq` to `originDeliveredSeqs` and persist that board before `sessions.send`. A seq already present MUST NOT send again, including after a new process loads the document. A send error MUST leave the claim in place. Exhausted dispatch failure MUST be delivered only as the `card.blocked` event that `noteDispatchFailure` already appends when the count reaches `dispatchFailureLimit`, with no extra turn.

The done prompt MUST be `Kanban root <cardId> is done.` followed by a newline and, only for a `card.completed` trigger, `Completion summary: <summary>` using that event's `summary`. When the root has one or more attachments, the prompt MUST then include a newline, `Attachments:`, and one absolute path per attachment. The blocked prompt MUST be `Kanban card <cardId> is blocked.` followed by a newline and `Reason: <reason>`, where `<reason>` is the `card.blocked` reason, or `awaiting input (<kind>)` for `card.awaiting_input`. A prompt longer than `GUEST_ATTACH_TEXT_MAX` MUST NOT send and MUST NOT claim that seq.

#### Scenario: Root done sends one turn

- **WHEN** subscribed root `root` is completed with summary `shipped` and one attachment
- **THEN** `sessions.send` is called once for the origin session with a prompt that contains `Kanban root root is done.`, `Completion summary: shipped`, and that attachment's absolute path, and a second scan sends nothing

#### Scenario: Blocked sends one turn with the reason

- **WHEN** a card in the subscribed tree is blocked with reason `need a decision`
- **THEN** `sessions.send` is called once with `Kanban card <id> is blocked.` and `Reason: need a decision`, and reloading the saved document does not send again

#### Scenario: Exhausted park is one blocked turn

- **WHEN** a subscribed card's dispatch failure count reaches `dispatchFailureLimit` and the service parks it with `blockCard`
- **THEN** `sessions.send` is called once with that failure text as the reason and is not called a second time for the same park

#### Scenario: Restart does not repeat a claimed seq

- **WHEN** the document already lists the done event seq in `originDeliveredSeqs` and the process starts again
- **THEN** `sessions.send` is not called for that seq
