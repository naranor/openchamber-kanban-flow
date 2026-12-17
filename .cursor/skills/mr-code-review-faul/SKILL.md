---
name: mr-code-review-faul
description: Perform a rigorous, refactoring-catalog style review of a GitLab merge request — security, vulnerabilities, code smells, architecture, contracts and docs — and produce a prioritised report. Use this skill whenever the user asks for a code review of a merge request / MR / PR, a "security review", "посмотри merge request", "сделай ревью кода", asks whether a branch is safe to merge, or wants a second opinion on a colleague's changes. Also use it as a pre-merge gate before approving. Not for reviewing local uncommitted edits that are not a merge request.
license: MIT
---

# MR Code Review

A review is a **set of hypotheses about how this change breaks** — in production, at the trust
boundary, in CI, in six months — each checked as cheaply as it can be checked, and each written down
with enough evidence that the author can act and a sceptic can verify.

Two rules carry most of the value:

1. **Every claim is either verified or explicitly marked unverified.** A confident wrong statement
   costs more than a missing remark.
2. **Separate observation from recommendation, and blocker from remark.** If everything is a blocker,
   nothing is. The credibility of the review lives in its blockers being indisputable.

The output is never "this is smelly". It is *the smallest change that removes the smell*, plus why it
matters **here**.

---

## Required input

- **MR URL** (or project path + IID). Everything else is discoverable.
- Optional: target branch, related ticket, whether the user wants inline threads posted in GitLab.

If the URL is missing, ask. Never review a guessed MR.

---

## Safety rules

Reviewing is read-only in practice: fetch the branch, build, run tests, read the registry, read the
job logs, post **comments**. These are fine.

Require explicit, per-action approval for:

- **Merging** the MR (or enabling auto-merge / merge-when-pipeline-succeeds). Approving the review is
  **not** approving the merge.
- **Creating** a Jira ticket, a Confluence page, a branch, or pushing a fix to someone's branch.
- **Write/destructive operations** against a shared environment (deploy, restart, migration).

Posting review threads is allowed but ask first: they are visible to the whole team. Present the
report as the primary artifact.

---

## Why the phases are in this order

Cheap before expensive; evidence before judgement; index before detail. The diff suggests
hypotheses, and each later phase either kills or confirms one. If you write conclusions before
verifying, you will keep ones you have stopped believing.

```
Phase 0  Frame       facts, prior reviews, ticket, pipeline   (5 min)
Phase 1  Index       full diff read + structured hit lists     (15–30 min)
Phase 2  Context     neighbours, blast radius, contracts
Phase 3  Verify      build, tests, mechanisms, scanners
Phase 4  Judge       hypotheses -> findings -> priorities
Phase 5  Write       report + next step, then stop
```

Skipping Phase 1 is the most common failure. Reviewing one interesting file deeply while never
listing the names of the other 49 is how you miss the finding in file 50.

---

## Phase 0 — Frame the MR

Get the facts before reading code.

```
gitlab-mr-get          -> title, author, state, draft, hasConflicts, sha, headPipeline, labels
gitlab-mr-notes-list   -> is this the first review? what did earlier reviewers say?
gitlab-pipeline-get    -> did it pass, and WHAT did it run?
jira-ticket-read       -> the ticket's acceptance criteria and hidden scope
```

Then clone / fetch and get the **real** diff — the GitLab API truncates large files and cannot be
grepped with line context:

```powershell
git clone --filter=blob:none --no-checkout <repo> .tmp/<slug>
cd .tmp/<slug>
git fetch origin "refs/merge-requests/<iid>/head:mr<iid>"
$base = git merge-base mr<iid> origin/master
git log --format='%h %an %ad %s' --date=short $base..mr<iid>
git diff --stat "$base...mr<iid>"
git diff "$base...mr<iid>" -- 'src/main/**' 'pom.xml' 'build.sh'
```

Notes that save time on Windows:

- Git writes its progress to stderr; PowerShell renders it as `NativeCommandError` with exit code 1
  even when the clone succeeded. **Check `Test-Path` / the resulting ref before concluding failure.**
- The native MCP tools take **numbered** argument names: `iid` (not `IID`) for `gitlab-mr-get`,
  `IID` for `gitlab-mr-notes-list`, `issueKey` for `jira-ticket-read`, `mergeRequestURL` alone for
  `gitlab-mr-get`. Guessing costs a round trip each; read the error, it names the missing key.

### What Phase 0 must produce

Write down four things before reading any code:

1. **The claim.** One or two sentences: what this MR says it does.
2. **The prior review state.** 0 human comments means you are the first reviewer — say so in the
   report, it changes how much the author has already been helped.
3. **The pipeline reality.** Green is not a security signal. Check what ran: was there a SAST/DTrust
   pass, and what are its thresholds? `MAX_CRITICAL_ISSUES=-1` and `-Ddtrust.approve.build.fail=false`
   mean *the gate never fails*. A green pipeline with an unenforcing gate is a finding, not a comfort.
4. **The commit story.** `refactoring per review comments` on a branch with **no review comments**
   means the history was reconstructed or the feedback was verbal. Note it; do not accuse.

Also record `hasConflicts` / `mergeStatus` — a conflicting MR cannot merge, and that is a blocker of
the cheapest possible kind.

---

## Phase 1 — Index first, then read

This is the discipline that separates this skill from "reading the diff". **You index before you
read in detail**, because the index tells you what must not be missed. `references/diff-indexing.md`
has the commands; the idea is:

Build five lists, in this order, with the shell — not by eye:

| List | How | Why |
|---|---|---|
| **Size map** | `git diff --stat` | Where does the risk live by volume? Docs? Vendored blobs? |
| **Surface** | `-- 'src/main/**'` | What new code is reachable at runtime at all? |
| **CSV of symbols** | `--numstat` → `path,adds,dels` | Sortable; find the 300-line file nobody mentioned |
| **Reducer commands** | per language, see below | Every regex hit is a hypothesis |
| **Read order** | compute it | Read in dependency order, not alphabetical |

Reducer commands for Java (adapt for others):

```powershell
# Every restriction / permission ever mentioned, with file:line — one call, whole repo
Get-ChildItem -Recurse src/main -Filter *.java |
  Select-String -Pattern 'allowAllAccess|allowIO|allowHostAccess|allowNativeAccess|allowCreateThread|allowEnvironmentAccess|allowExperimentalOptions|allowPolyglotAccess|newBuilder\(|FileSystem\.|setFeature|ACCESS_EXTERNAL|SecurityManager|setAccessible|Class\.forName' |
  ForEach-Object { $_.Path.Replace("$PWD\","") + ":" + $_.LineNumber + "  " + $_.Line.Trim() }
```

The point is that **the reducer is run over the whole repository, not over the diff**. A guard added
in `X` and missing in pre-existing `Y` is the most common security bug there is, and it is invisible
to diff-only reading.

Then read in this order:

1. **New code in dependency order** — a class before its caller, a config before what it configures.
2. **The changed lines of touched classes**, then their **whole** current file.
3. **Every neighbour the diff did not touch** but whose behaviour changed (a new parameter, a new
   enum value, a new exception type, a new null path).
4. **Tests** — read them for what they *cannot* fail on, not for coverage.
5. **Docs** — treat every snippet as executable (Phase 4).
6. **Build files and vendored blobs last**, because they are the ones people skim.

While reading, keep three lists (they become report sections):

- **New attack surface** — new inputs, sinks, dependencies, file/network access, deserialization,
  `eval`, path building, XML/XPath/YAML parsing, regex compiled from input.
- **New trust boundaries** — does this run untrusted *data*? Does it run untrusted *code*? Does it
  weaken a boundary that existed?
- **New contracts** — public API, nullability, encoding, error types, documented behaviour.

---

## Phase 2 — Context, not just the diff

The bugs that matter in a review are almost always **interaction bugs with code that was already
there**. Four concrete questions:

1. **Blast radius.** For each new or changed public method, find *every* caller. `getCurrentOptional`,
   `getDatasets()`, `saveDataset(...)` — where do the bytes actually end up? In the MR I reviewed, an
   API documented as "stores JSON without validation" turned out to write straight into Node
   Inventory; that fact lived four files away and was the whole finding.
2. **Trust provenance.** Trace each new parameter back to its origin: HTTP body, MQ message, DB row,
   script artifact, config file. `integrationPackage` looked like a harmless string until it was
   traced into `Path.of(...)`.
3. **Duplicated policy.** Count how many places decide the same thing — `if (lang == PYTHON)` in two
   files, security settings copied into a third parser, an exclusion in `pom.xml` that another
   dependency brings back. The count is the bug count.
4. **Lifecycle and state.** Is the new component a singleton? What is created per request, per pod
   start, per context? `@PostConstruct` unpacking a virtual filesystem on every boot, a `Format` per
   record, a `TransformerFactory` per `toXml()` — these are perf findings, and perf findings need
   numbers (Phase 3).

---

## Phase 3 — Verify, don't assert

`references/verification-playbook.md` holds the concrete recipes. Priorities:

### 3.1 Build and test

```powershell
mvn "-DskipTests" "-Dmaven.test.skip=true" compile
mvn "-Dtest=NewTestClass" test
mvn dependency:tree > .tmp/tree.log
```

PowerShell mangles unquoted `-Dfoo=bar`; quote each flag. Mine
`target/surefire-reports/TEST-*.xml` for `time=` attributes — that is how "this looks slow" becomes
"+6.5 s per invocation, measured". If a test passes, ask what it proved; if it fails, ask whether it
failed for the reason it was meant to check.

### 3.2 Reproduce the merge situation

Do not trust `hasConflicts` alone:

```powershell
git merge-tree --write-tree origin/master <mr-sha>
```

Also diff **shared version pins** against master. A branch that still pins an old library will
conflict and, worse, may be "fixed" against an API that no longer exists.

### 3.3 Verify each security mechanism: *what exactly does it cover?*

The question is never "is there a sandbox / a check / a hash". It is **what does it cover, and how do
I know?** Then:

- **Enumerate every construction site** of the protected object and diff the configuration field by
  field. `pythonContextBuilder()` hardened + `Context.newBuilder()` bare = bypass, not optimisation.
- **Check whether the guard survives the error path.** A `toRealPath()` containment check that throws
  `NoSuchFileException` for a legitimate missing file never reaches its guard; the caller sees one
  exception for two very different situations.
- **Check whether the policy is later overridden.** A restrictive policy set in a factory that the
  caller immediately overwrites with a wider one is worse than no policy: it reads as protection.
- **Test the doubt away.** When a containment/escape question is cheap to settle, settle it —
  a `jshell` one-liner removes the doubt permanently instead of arguing about it. The classic case:
  on temp-dir names, a **String** prefix check accepts `…/ndp-python-123evil` against
  `…/ndp-python-123`, while `Path.startsWith` (component-wise) rejects it.

### 3.4 Treat scanners as witnesses, never as judges

If a scan runs on the MR, read **what it inspected and what it was allowed to fail on**. Report
false positives you can predict (a parser bundle full of `__proto__` sanitizer entries will trigger
`nosql-proto-pollution`), and report false *negatives*: a gate configured with `-1` thresholds, a
`-D...fail=false`, a scope that excludes `src/main`.

---

## Phase 4 — Judge: hypotheses into findings

Convert the index and the evidence into findings, then into a verdict. `references/findings-taxonomy.md`
holds the catalogue of what to look for, by domain and by smell family, with the triage table.

### 4.1 Every finding needs four parts

| Part | Example |
|---|---|
| **Location** | `ScriptExecutionContextProvider.java:64` |
| **Mechanism** | `allowAccessInheritance(true)` lets guest code reach inherited members, bypassing `@Export` |
| **Consequence, as a scenario** | a Python script calls `getClass()` on a host object and walks reflection |
| **Smallest fix** | drop the flag; if `toString` is needed, export it explicitly |

A finding missing any of the four is a remark, not a finding.

### 4.2 Rank by consequence, not by line number

- **Blocker** — removes a safety property, prevents the build/merge, or will produce a production
  failure. Must be indisputable; when in doubt it is not a blocker.
- **Important** — will bite, but not before merge.
- **Remark** — naming, consistency, bundled unrelated changes.

### 4.3 Ask the questions that produce findings

Cheap, high-yield, in the order they usually pay:

1. *What happens on `null` / empty / `""` / a 50 MB input?* — the sibling-methods asymmetry and the
   silent swallow are found this way.
2. *Who else writes this value?* — duplicated policy.
3. *What if the caller changes tomorrow?* — fragile cleverness, open-failure guards.
4. *What does the operator see at 03:00 when this fails?* — error surface, log leaks.
5. *What would make the new test red?* — if nothing, the test is decoration.
6. *Is this change needed for this ticket?* — unrelated bundled bumps (`*-SNAPSHOT` version moves,
   formatting sweeps) belong in their own MR.
7. *What does the doc claim, and does the snippet run?* — docs are copied into production code.

### 4.4 Credit the good work

Name the defences that **are** right, with how you verified them — XXE hardening, `toRealPath()`
containment, a read-only `FileSystem`, a hash manifest that matches a freshly downloaded tarball.
This is not politeness: it tells the author which instincts to keep, and it tells the next reviewer
what you already checked so they do not re-litigate it.

---

## Phase 5 — Write it

Use `references/report-template.md`. The structure exists because a review has three readers: the
author (wants fixes), the approver (wants the verdict), the next reviewer (wants to know coverage).

Non-negotiables of the artifact:

- **Verdict first**, one paragraph of reasoning.
- **Blockers table, then details** — one subsection per blocker, each with a quoted snippet.
- **A "what I verified / what I could not verify" table.** This is the difference between a review
  and an opinion.
- **`file:line` for every claim.** Uncited claims read as impressions.
- **A prioritised action table** (Blocker / High / Medium / Low → file).
- **A picked-up checklist** at the end, so the review has an exit condition.

Save it to `.tmp/review-MR<iid>-<slug>.md` (and anywhere else the user asks). Keep the artifact in
**one** language; match the user's language for the chat reply. Rewrite the file rather than mixing.

### Then state, explicitly, what you did not do

> No inline comments were posted. No merge was performed. The build was not run (no Artifactory
> access from this machine), so §5 is asserted from code structure only.

---

## Anti-patterns this skill exists to prevent

| Anti-pattern | Why it is wrong | Do instead |
|---|---|---|
| Reviewing the diff only | The neighbour that bypasses the guard is not in the diff | Reducer over the whole repo |
| Reading one file deeply | You will miss the risk in the file you skipped | Index all files first, in compute order |
| "Insecure", "risky", "should be refactored" | Not actionable, invites argument | Mechanism + scenario + smallest fix |
| Reporting a defence as an attack | A sanitizer contains the signatures it detects | Find the call site before flagging |
| Trusting a green pipeline | Gates are often configured not to fail | Read what ran and its thresholds |
| Everything is a blocker | Nothing is, and the team starts skimming | Strict blocker; rest is ordered |
| Asserting what you could not verify | One wrong confident claim discredits the rest | Verify, or mark unverified, or drop |
| Praising nothing | The author cannot tell which instincts to keep | Credit named, verified defences |

---

## Working notes

- Re-read your hypothesis lists before concluding. The fun part is one file; the finding is often in
  another.
- Prefer the smallest true statement. "This exposes host file access via JS contexts" is actionable;
  "the sandbox is inadequate" is a debate.
- When a finding depends on a framework behaviour you are not certain of (Graal interop inheritance,
  `TransformerFactory` SPI cost, UMD `this` in strict mode), say **which** behaviour you relied on.
  That is what makes the finding checkable rather than authoritative.
- Two findings that share a root cause belong in one entry with one fix, not two entries.
- If the MR is large and conflicted, say so in the header and keep reviewing — "it's stale" is not a
  review.
- The review ends when the artifact exists and the next step is stated. Do not merge. Do not open
  tickets. Do not push.
