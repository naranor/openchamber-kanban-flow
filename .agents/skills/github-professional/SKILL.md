---
name: github-professional
description: >
  UNNEGOTIABLE LAW for GitHub operations. Enforces Verified Delivery Protocol (VDP). 
  Zero-drift branch management and 100% CI command shadowing.
license: MIT
---

# GitHub Professional: Verified Delivery Protocol (VDP)

## I. BRANCH SOVEREIGNTY (Immutable Laws)

### 1. The Death of Stale Branches
- **LAW:** EVERY new task MUST start from a fresh pull of `main`.
- **FORBIDDEN:** Reusing existing branches for new logic.
- **FORBIDDEN:** Committing to any branch where `gh pr view` returns `MERGED` or `CLOSED`.
- **MANDATORY START:**
  ```bash
  git checkout main && git pull origin main && git checkout -b <type>/<slug>
  ```

### 2. Remote Truth Synchronization
- **LAW:** You do not know the repository state. Only `origin` knows.
- **ACTION:** Before ANY commit or push, run `git fetch origin --prune`.
- **ACTION:** If the branch is behind `main`, you MUST `git rebase origin/main`.

## II. CI SHADOWING (Technical Parity)

### 3. Bit-for-Bit Command Replication
- **LAW:** Local validation must be an EXACT clone of the CI pipeline.
- **ACTION:** You MUST read `.github/workflows/ci.yml`.
- **ACTION:** You MUST extract the `run:` strings for `lint` and `test` jobs.
- **ACTION:** You MUST execute those EXACT strings locally.
- **EXCEPTION:** If the CI command is impossible to run locally (e.g., container-specific), you must document the closest local equivalent in `MEMORY.md`.

### 4. Formatting Atomic Clock
- **LAW:** Auto-formatters are destructive to lint-suppression.
- **ACTION:** If `ruff` or any formatter changes a single byte, you MUST RE-RUN the CI lint command. No exceptions.

## III. DELIVERY INTEGRITY

### 5. Surgical Commits
- **LAW:** One task, one branch, one clean history.
- **ACTION:** Use `git commit --amend` or `git rebase -i` to maintain a single meaningful commit per logical change before PR creation.
- **ACTION:** Final push MUST use `git push --force-with-lease`.

### 6. PR Metadata Perfection
- **LAW:** A PR without a "Why" is technical debt.
- **ACTION:** `gh pr create` must include: (1) Problem description, (2) Proposed solution, (3) Verification proof (local CI log summary).

## IV. ENFORCEMENT CHECKLIST (Blocking)
1. [ ] Am I on a fresh branch from the latest `main`?
2. [ ] Did I run the EXACT `run:` commands from `ci.yml`?
3. [ ] Is the PR status confirmed as OPEN or NEW?
4. [ ] Did I verify linting AFTER the last formatting change?

**FAILURE TO EXECUTE THESE STEPS IS A PROTOCOL VIOLATION AND GROUNDS FOR IMMEDIATE ROLLBACK.**
