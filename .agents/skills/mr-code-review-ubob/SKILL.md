---
name: mr-code-review-ubob
description: Perform a rigorous security and code-quality review of a GitLab merge request. Use this skill whenever the user asks to review a merge request / MR / PR, do a "security review", "code review", "review this diff", "посмотри merge request", "сделай ревью кода", or asks whether a branch is safe to merge — even if they only paste an MR URL and nothing else. Also use it when the user wants a second opinion on somebody else's changes, or a pre-merge gate before approving. Do not use it for reviewing local uncommitted edits that are not a merge request.
license: MIT
---

# Merge Request Code Review

A good MR review is not a reading exercise. It is a **set of hypotheses about how the change breaks** — in production, in CI, in the security boundary, in six months — each of which you then check cheaply.

The single most valuable habit in this skill: **every claim in the final report is either verified or explicitly marked as unverified.** A confident wrong statement costs the team more than a missing remark. When you cannot verify something (no DB, no cluster, no network), say so and drop it from the findings rather than softening it into an assertion.

## Required Input

- **MR URL** (or project + IID). Everything else can be discovered.
- Optional: target branch, related ticket, whether the user also wants inline comments posted in GitLab.

If the URL is missing, ask. Do not review a guessed MR.

## Safety Rules

Reviewing is almost entirely read-only, so most things are safe to do freely: fetching the branch, building, running tests, querying the registry, posting **comments** to the MR.

Things that need explicit, per-action approval — these change state or cost real money:

- **Merging the MR.** Never merge, never auto-merge, never enable merge-when-pipeline-succeeds, unless the user asked for that specific merge in that specific message. Approval of the review is, by itself, **not** approval to merge.
- **Creating a ticket or a wiki page.** Propose the content instead.
- **Pushing a fix** to somebody else's branch.
- Running anything destructive against a shared environment (deploy, restart, data migration).

If the user wants inline comments, that is allowed and often the best deliverable — but keep the report as the primary artifact and ask before posting, because comments are visible to the whole team.

## Why this order

The workflow below runs cheap checks before expensive ones, and evidence gathering before judgement. That ordering matters: the diff suggests hypotheses, and every later step either kills or confirms one. If you write the report first and test later, you will keep conclusions you have already stopped believing.

## Phase 0 — Frame the MR (2 minutes)

Get the facts before reading code:

1. `gitlab-mr-get` — title, author, state, `draft`, `hasConflicts`, `sha`, `headPipeline`, target branch, labels.
2. `gitlab-mr-notes-list` — **is this the first review?** If there are prior human comments, your review must engage with them, not repeat them. Also check whether earlier feedback was addressed.
3. `gitlab-mr-diff-download` **and** a real `git diff` against the merge base. The GitLab diff API truncates large files and cannot be grepped with line context; the local clone always can.
4. `gitlab-pipeline-get` — did it actually pass, and **what did it run?** A green pipeline that contains no security scan, or whose quality gate has `MAX_CRITICAL_ISSUES = -1`, tells you nothing about security. Note that gap; it becomes a finding.
5. Read the MR **description and linked ticket**. If the description is an empty template (`## Change description`), the MR does not explain itself — that is itself worth a remark.

Write down, in one or two sentences, what this MR claims to do. You will check that claim against the diff later; a diff that does more than the description says is a smell.

## Phase 1 — Read the diff properly

Read the whole diff before forming an opinion. While reading, keep three lists:

- **New attack surface** — new inputs, new sinks, new dependencies, new file/network access, new deserialization, new `eval`, new path building.
- **New trust boundaries** — does this code run untrusted input? Does it run *as* untrusted code? Does it weaken a boundary that existed?
- **New contracts** — public API, nullability, encoding, error types, documented behaviour.

See `references/security-checklist.md` for the catalogue of things to look for, organised by category. Skim it once before every review; the categories are what make the list findable.

Two diff-specific habits that catch a lot:

- **Read the neighbours, not just the changed lines.** Most real bugs in a diff are interaction bugs with code that was already there. If a method gains a parameter, find every caller — including the ones the diff did not touch.
- **Read the tests for what they *don't* cover.** A new test that exercises the happy path of each new language in *separate* runs says nothing about the interaction between them. Ask what the test would have to look like to fail if the feature were broken.

## Phase 2 — Build it and run it (this is where reviews stop being opinions)

Never skip this when a build is even theoretically possible. It converts "this looks wrong" into "this fails" or "this is fine", and both are worth more.

```
mvn -DskipTests -Dmaven.test.skip=true compile     # does it build at all?
mvn -Dtest=NewTestClass test                       # do the new tests pass?
mvn dependency:tree                                # what actually landed on the classpath
```

Practical notes:

- If the build needs the internal Artifactory, it usually just works from the office network. Run it once **online** to populate the cache, and use `-o` (offline) only afterwards.
- On PowerShell, pass Maven flags as separate quoted arguments: `mvn "-DskipTests" "-Dmaven.test.skip=true" compile`. An unquoted `-Dfoo=bar` gets mangled by the shell.
- **Mine the test reports for evidence.** `target/surefire-reports/TEST-*.xml` carries per-test `time=` attributes. Startup costs, timeout risks and quadratic behaviour all show up there, and you can quote real numbers instead of adjectives.
- If a test *passes*, ask what it proved. If a test *fails*, check whether it failed for the reason it was meant to check.

For "does this break at merge time", do not trust `hasConflicts` alone — reproduce it:

```
git fetch origin
git merge-tree --write-tree origin/master <mr-sha>
```

This prints the conflicting paths without touching the working tree. **Also compare shared versions**: a branch that still pins an older library version than master will conflict and, worse, may be "fixed" against an API that no longer exists.

## Phase 3 — Verify the security claims

This is the part most reviews skip, and it is where this skill earns its keep. For every security mechanism in the diff, ask: *what exactly is protected, and how do I know?*

Use `references/security-checklist.md` for the full catalogue. The three checks that pay off most often:

### 3.1 Does the guard cover the whole surface?

A guard applied to one call site while a sibling call site bypasses it is the most common security bug in well-intentioned code. Enumerate **every** construction site of a sandboxed object, and compare their configuration field by field.

### 3.2 Is the containment check component-wise, or a string prefix?

`path.startsWith(dir)` on `java.nio.Path` is component-wise and safe. The equivalent on `String`, or with a missing separator, is not — `…/tmp/ndp-python-123-evil` passes a string prefix check against `…/tmp/ndp-python-123`. When in doubt, **test it** in `jshell` rather than reasoning about it; it takes thirty seconds and removes the doubt permanently.

### 3.3 Integrity of newly vendored third-party code

If the MR adds a library, vendored JS, a Python package, or a new registry, check the supply chain. `references/integrity-verification.md` has the concrete commands, including the hash comparison that turns "the lockfile says so" into "I downloaded it and it matches".

**Important nuance about scanners.** A security scan of a minified bundle will flag strings like `__proto__`, `nosql-proto-pollution`, `log4shell-jndi`. Those are frequently **the sanitizer**, not the vulnerability — a library that defends against injection necessarily contains the signatures it looks for. Before reporting a minified file as malicious, locate the code that *uses* the flagged string. Reporting a defence as an attack destroys your credibility on the real findings.

## Phase 4 — Hunt the code smells

Security findings get the attention; smells decide whether the code survives the next year. Use `references/code-smells.md` for the catalogue tied to the examples from real reviews.

The smell families that recur, in the order I usually find them:

1. **Boundary leaks** — a value crosses a module/layer boundary unvalidated, so every consumer must re-validate (and one of them forgives).
2. **Duplicated policy** — the same decision (`if (lang == PYTHON)`) written out in two places; the next change updates one.
3. **Inconsistent contracts** — two adjacent methods handling `null`/empty differently.
4. **Fragile cleverness** — a guard whose correctness depends on an invariant nobody wrote down, or that silently disappears when the caller changes.
5. **Leaky abstractions in a public API** — names that promise one thing (`getFirstChild`) and deliver another (`getFirstChildNodeIncludingWhitespace`).

For each smell, the useful output is not "this is smelly" but **the smallest change that removes it**, plus why it matters here. "Extract these three lines into `setDataset()`" beats "this method is long".

## Phase 5 — Check the documentation and the contract

Docs are code: people copy them. If the MR adds documentation, treat every snippet as executable.

- Copy each snippet mentally (or literally) onto the new API. Does it run?
- Does the prose match the snippet? A paragraph that says "returns an empty string when missing" followed by an example that would throw is a real defect, because the reader trusts the prose and not the code.
- Is the documented behaviour actually reachable? Check whether the binding/export exists in **all** flows, not just the one the docs were written against. A helper that is bound in one entry point and not another is a documentation lie with a stack trace attached.

## Phase 6 — Write the report

The report is the deliverable. Structure it so the reader can act, and so a sceptical reader can check you.

See `references/report-template.md` for the exact shape. The principles behind it:

- **Lead with a verdict the team can act on** (`Request changes` / `Approve with comments` / `Approve`), and a one-paragraph reason. Nobody reads a 200-line review to discover whether it blocks.
- **Separate blockers from improvements.** A blocker is something that must change before merge (a broken security boundary, a non-merging branch, a wrong document that will be copied). Everything else is a suggestion, however strong.
- **Tier findings by severity, not by position in the diff.** Finding order should communicate importance.
- **Cite `file:line` for every claim.** Uncited claims read as impressions.
- **Mark verification status.** Say what you ran, what you measured, and what you did **not** check. This is the difference between a review and a vibe.
- **Give the fix, not just the complaint.** Ideally as a small snippet or a named extraction.
- **End with a checklist** the author can tick, so the review has an exit condition.

### Report an honest limitation

If a hypothesis could not be tested — no database available, no cluster, no network — **do not include it as a finding**. Mention it in an explicit "not verified" line, or drop it. Prepared and followed-through-but-inconclusive findings belong in neither the blocker list nor the recommendations; they belong in the note, because the author cannot act on them and the next reviewer will simply re-litigate them.

### Language

Match the language the user wrote in for the chat summary, but keep the written artifact's language consistent throughout. If they later ask for the other language, rewrite the file rather than translating inline — mixed-language artifacts age badly.

## Phase 7 — Offer the next step, then stop

A review has natural follow-ups, and they need different levels of consent:

| Follow-up | Consent needed |
|---|---|
| Save the report to a file | none — just do it if asked |
| Post findings as **inline comments** in the MR | ask first; then post them |
| Create a **ticket** for a follow-up item | propose content, wait for explicit yes |
| **Merge** | only on an explicit, specific instruction |

After delivering, state plainly what you did and did not do (comments posted? merge performed?), so there is no ambiguity about the MR's state.

## Working notes

- **Re-read the hypothesis list before concluding.** It is easy to spend all the effort on the part that was fun and leave a whole category unexamined.
- **Prefer the smallest true statement.** "This exposes host file access via JS contexts" is actionable; "the sandbox is inadequate" invites argument.
- **A green pipeline is not a security signal** unless you have read what the pipeline runs.
- **Look at `git log` on the branch** if the MR is large. Commits that say "refactoring per review comments" on a branch with no review comments tell you the history was reconstructed, not worked through.
