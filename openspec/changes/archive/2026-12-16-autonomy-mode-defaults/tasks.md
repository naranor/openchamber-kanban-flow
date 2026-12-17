## 1. Domain profile and command

- [x] 1.1 Add `AUTONOMY_MODE_PROFILE` and `applyAutonomyProfile` in domain; wire `BoardCommand` / `applyBoardCommand`
- [x] 1.2 Unit-test profile values, four-field apply, project untouched, and empty board still omits the fields

## 2. Service apply

- [x] 2.1 Add `applyAutonomyProfile` to `APPLY_TYPES` and validate `{ nowIso }`
- [x] 2.2 Service test: apply writes profile fields and leaves `defaultProjectId` unset

## 3. UI and README

- [x] 3.1 Add Apply autonomy profile control in board-settings dispatcher section; refresh drafts on success
- [x] 3.2 Update README autonomous section for the action without adding a digit; extend the no-digit / naming assertions

## 4. Check

- [x] 4.1 Run targeted tests and `bun run check`
