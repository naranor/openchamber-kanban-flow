## Context

Master already has autonomous dispatch, review, tick, and failure parking. The five owner fields stay unset on `createEmptyBoard`. README documents unset meaning and forbids digits in that section. The owner approved an explicit autonomy profile with fixed values and no project id in the profile.

## Goals / Non-Goals

**Goals:**

- One owner-approved profile constant: `maxConcurrentRunning=5`, `waitingInputPollSeconds=10`, `dispatchFailureLimit=3`, `reviewPolicy=agent-review`.
- Domain command `applyAutonomyProfile` that patches those four fields via the same persistence path as `setBoardDispatcherSettings` and does not include `defaultProjectId` in the patch.
- Service apply type and UI control that invoke that command.
- Tests that lock the constant values and assert project is untouched.
- README mentions the apply action without digits.

**Non-Goals:**

- Filling fields in `createEmptyBoard`.
- Writing or inventing `defaultProjectId`.
- Changing dispatcher/review algorithms.
- Putting profile digits into README.
- Push, MR, or git worktree.

## Decisions

1. **Named constant + command, not UI-only patch.**  
   `AUTONOMY_MODE_PROFILE` in domain is the single product source for the four values. `applyAutonomyProfile(board, { nowIso })` calls `setBoardDispatcherSettings` with that patch (keys present only for the four fields). UI and service both use the command so API and dialog cannot drift.

2. **Do not clear or set `defaultProjectId`.**  
   Omitted from the patch means current value kept (including unset). Matches owner decision and existing “empty project = no board default” semantics for model steps.

3. **Reuse `board.dispatcher_settings_set` event (or append the same kind setBoardDispatcherSettings uses).**  
   Prefer reusing the living settings-set event so timeline and serializers stay one path. If the living event requires listing changed keys, include only the four profile keys. Avoid a second event kind unless persistence rules force it.

4. **UI: one button in the existing board-settings dispatcher section.**  
   Label: `Apply autonomy profile`. On success, refresh drafts from the board. Busy/error follow Save dispatcher settings patterns. Does not auto-open or auto-apply on board create.

5. **Capability split.**  
   New `autonomy-profile` owns the payload and apply contract. Thin deltas on `board-persistence`, `board-service`, the settings-surface living spec (`board-dispatcher` / `board-filters` as required by current ownership), and `autonomy-chain` README wording.

## Risks / Trade-offs

- [Profile values look like silent defaults] → Mitigation: apply only on explicit command; `createEmptyBoard` unchanged; README states opt-in.
- [README no-digit test conflicts with documenting numbers] → Mitigation: numbers only in constant + specs/tests; README names fields and action only.
- [APPLY_TYPES count in living `board-service` may already drift] → Mitigation: when editing that requirement, set the count to the actual post-change length; do not invent a wrong smaller number.
- [Owner said agent-judge] → Mitigation: store `agent-review`, the only agent review enum value.

## Migration Plan

- No data migration. Existing boards keep current settings until the owner applies the profile or edits fields.
- Rollback: remove the command/UI; boards that already applied keep stored values (same as any settings save).

## Open Questions

- None.
