---
name: openspec-sff
description: Full OpenSpec pipeline with dual cross-review on every planning artifact, then implementation on a new git branch. Use when the user says "/opsx:sff", "opsx:sff", "opsx sff", or "openspec sff".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openchamber-kanban-flow
  version: "1.0"
---

Run the supervised fast-forward pipeline for one change. The user already approved every step below, including the commits, the branch, the merge into the integration branch, and the archive. Do not ask for confirmation between steps. Do not push. Do not open a merge request or a pull request. Do not create a git worktree.

**Input**: `/opsx:sff <цель>`. `<цель>` is a kebab-case change name or a description. Derive a kebab-case name from a description. If the goal text is missing, ask once what to build, then run the pipeline.

**Store and project check**: same rules as `openspec-new-change`. If a store is selected, pass `--store <id>` on every OpenSpec command that accepts it. If there is no OpenSpec root, stop and ask. Do not run `openspec init` unless the user asked for it in this message.

**Skills to follow for each step**

- Create the change with `openspec-new-change`.
- Each `/opsx:continue` follows `openspec-continue-change` and creates exactly one artifact.
- Implementation follows `openspec-apply-change`, with the branch overrides in this skill.
- Verification follows `openspec-verify-change`.
- Spec sync follows `openspec-sync-specs`.
- Archive follows `openspec-archive-change`.

Schema instructions that say to use a worktree, to push, or to open a PR are overridden by this skill for this run.

## Planning loop

Artifact order:

1. brainstorm
2. proposal
3. design
4. specs
5. tasks
6. plan

`tasks` is cross-reviewed twice. The second pass happens after `plan` exists and before the `plan` review.

1. Run `/opsx:new <name>`, then one `/opsx:continue` so `brainstorm` exists.
2. Cross-review `brainstorm`. Fix every finding.
3. `/opsx:continue` to create `proposal`.
4. Cross-review `proposal`. Fix every finding.
5. `/opsx:continue` to create `design`. If `design` was already written, review that file. Do not write a second design.
6. Cross-review `design`. Fix every finding.
7. `/opsx:continue` to create `specs`. One spec file per capability in the proposal.
8. Cross-review `specs`. Fix every finding.
9. `/opsx:continue` to create `tasks`.
10. Cross-review `tasks`. Fix every finding.
11. `/opsx:continue` to create `plan`.
12. Cross-review `tasks` again, against the plan and the specs. Fix every finding.
13. Cross-review `plan`. Fix every finding.

Do not start the next `/opsx:continue` while a review finding is still open.

## Cross-review

For the artifact just written, launch **two** subagents in parallel. They only read. They must not edit files, and they must not see each other's output.

- Reviewer A looks for weak spots, contradictions, missing cases, and statements that cannot be tested.
- Reviewer B looks for what must be clarified or added, scope holes, and conflicts with `openspec/goals/` and the code that already exists.

Give each reviewer the change name, the artifact path, and the goal text. Each returns findings as a list. A finding has the file, the quote, what is wrong, and the concrete change to the text.

The parent agent merges both lists and edits the artifact until every finding is resolved in the text. Do not drop a finding because the other reviewer disagreed. Resolve the disagreement in the artifact. Then re-read the file and confirm the finding is gone.

## Branch, not a worktree

After `plan` is fixed:

1. Detect the integration branch: `main` if it exists, otherwise `master`.
2. If the worktree has changes outside `openspec/changes/<name>/`, stop and report them. Do not mix them into the branch.
3. Create and check out a new branch named `<name>` from the current HEAD.
4. `git worktree add` is forbidden. `.worktrees/` is forbidden. Do not follow the superspec apply instructions that create a worktree.
5. Commit only `openspec/changes/<name>/` on this branch. Message: why these specs exist. Do not stage dotfiles.
6. Stay on `<name>`. Run `openspec-apply-change` here until every task is done. Record in `apply.md` that the work ran on branch `<name>` and that no worktree was used.
7. Commit the implementation on `<name>` before leaving the branch. That commit is what the merge carries.

## Verify, merge, archive, final commit

1. On `<name>`, run `openspec-verify-change`. If it fails, fix the implementation and verify again. Do not archive while verify fails.
2. Check out the integration branch. `git merge <name> --no-edit`. Do not push. Do not call `gh pr create`. Do not open a GitLab merge request.
3. On the integration branch, run `openspec-sync-specs` for this change, then `openspec-archive-change`. Delta specs land in `openspec/specs/`. The change directory moves to `openspec/changes/archive/`.
4. Final commit on the integration branch: the merge result plus the sync and the archive. Do not stage dotfiles. Do not push.

## Stop only for these

- No OpenSpec root.
- The goal text is empty and the user did not answer the one question.
- Dirty files outside this change before the branch is created.
- Verify still fails after a fix attempt that did not change the failure.
- The merge does not apply cleanly.

Do not stop to ask whether to review, commit, merge, or archive.
