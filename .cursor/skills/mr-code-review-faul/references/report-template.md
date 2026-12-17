# Report template

A review has three readers and the report must serve all of them:

- the **author** — wants the fixes, ordered;
- the **approver** — wants the verdict, in the first screen;
- the **next reviewer** — wants to know what you checked, so they do not re-litigate it.

Keep it in **one** language. Save as `.tmp/review-MR<iid>-<slug>.md`.

---

```markdown
# Code Review — !<iid> <title>

| | |
|---|---|
| **Merge request** | [!<iid>](<url>) |
| **Project** | `<group/project>` |
| **Branch** | `<source>` → `<target>` |
| **Author** | @<username> |
| **Ticket** | [<KEY>](<url>) — <summary>, <type>, <estimate> |
| **Head commit** | `<sha>` |
| **Base commit** | `<sha>` |
| **Diff** | <n> files, +<adds> / −<dels> |
| **Pipeline** | [#<id>](<url>) — <status> (what it actually enforced: <gate>) |
| **Merge status** | `<mergeStatus>` — :warning: conflicts / :white_check_mark: clean |
| **Review scope** | security, vulnerabilities, code smells, architecture |
| **Reviewed** | <yyy-mm-dd> |

## Verdict: <Approve / Approve with comments / Request changes>

<One paragraph. The reasoning, not a list. Say what is good first when it is genuinely good, then
the one sentence that justifies the verdict.>

### Reviewed in context
<What you looked at beyond the diff: neighbours, callers, the ticket, prior review threads,
Upsource/MR comments. State "no prior human review threads — this is the first review" when true.>

---

## 1. What was verified

| Check | How | Result |
|---|---|---|
| Branch compiles | `mvn compile` | BUILD SUCCESS / not run |
| New tests | `mvn -Dtest=... test` | 12/12 green |
| Cost | surefire `time=` | +<x> s per invocation |
| Containment | `jshell` `Path.startsWith` | component-wise, safe |
| Conflicts | `git merge-tree --write-tree` | <n> paths |
| Prior reviews | `gitlab-mr-notes-list` | 0 human comments |
| Pipeline gate | `gitlab-pipeline-get` | <what it can fail on> |

> **Limitation:** <what you could not run, and therefore what is asserted from structure only.>

---

## 2. Blockers

| # | Problem | Where |
|---|---|---|
| B1 | <one line, mechanism stated> | `<File.java:64>` |

### B1 — <short title>

```java
<the offending snippet, with context enough to judge>
```

**Mechanism.** <what the runtime/framework actually does>

**Consequence.** <a scenario, not an adjective: "a Python script calls getClass() on a host object
and walks reflection…">

**Fix.**

```java
<the smallest change, or a named extraction>
```

---

## 3. Important (not blockers, but in this MR)

| # | Problem | Where | Why now |
|---|---|---|---|
| I1 | … | `<File:line>` | … |

---

## 4. Code smells

| Location | What is wrong | What I would do |
|---|---|---|
| `<File:37>` | eager init at startup, needed rarely | lazy `computeIfAbsent` |

Ordered by consequence, not by line number.

---

## 5. Security

Split into what is **protected** and what is **not**. The protected half tells the author which of
their defences you actually checked.

### Properly protected (verified)
- <mechanism> — <how I know>

### Not protected
1. <gap> — <what an attacker gets>

### Supply chain and process
- <vendored integrity, registry policy, gate thresholds>
- <scanner false positives to expect on this MR>

---

## 6. Performance
Only when the diff plausibly changes cost. Numbers or nothing.

---

## 7. Priority table

| Priority | What | Where |
|---|---|---|
| **Blocker** | … | `…:line` |
| **High** | … | `…:line` |
| **Medium** | … | `…:line` |
| **Low** | … | `…:line` |

---

## 8. Closing

<One short paragraph: the verdict restated with its reason, and what the cheapest path to green is.>

<Suggested next step, and whether you are offering to post inline threads.>

---

## Checklist for the author

- [ ] Resolve conflicts with `<target>`
- [ ] B1: …
- [ ] I1: …
- [ ] <docs / tests / deps>
```

---

# Writing notes

**Lead with the verdict.** Nobody reads 200 lines to find out whether it blocks.

**Cite, always.** `File.java:57` — or it did not happen.

**Mechanism, scenario, fix.** A finding without a scenario is a remark; one without a fix is a
complaint.

**Rank by consequence.** Finding order communicates importance more reliably than any label.

**Credit good work with verification.** "XXE hardening: `disallow-doctype-decl` plus
`ACCESS_EXTERNAL_*=""` — unusual and right" is not politeness; it tells the author which instincts to
keep and the next reviewer what is already covered.

**Say which framework behaviour you relied on.** "I am relying on `allowAccessInheritance(true)`
exposing inherited members" makes the finding checkable instead of authoritative. If you could not
test it, say so in the same breath.

**Mark the unverified explicitly.** One line under §1 beats a hedge buried in §4.

**Do not pad.** Twenty trivialities and one missed blocker teach the team to skim. If a smell does not
change a decision, it goes in the priority table's Low row — or nowhere.

**Separate observation from recommendation.** "The constructor takes eight parameters" is an
observation; "extract a `ScriptRuntime`" is a recommendation. Mixing weakens both.

**State the end state.** End the delivery with what you did **not** do:

> No inline comments were posted. No merge was performed. The build was not run, so §6 is a
> multiplication, not a measurement.
