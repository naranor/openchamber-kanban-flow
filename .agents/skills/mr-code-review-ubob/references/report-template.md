# Report template

Use this shape unless the user asked for something else. It exists because a review has three different readers: the author (wants the fixes), the approver (wants the verdict), and the next reviewer (wants to know what was and was not checked).

---

## Header block

Facts, so the report can be found and dated later.

```markdown
# Code Review — MR !<iid> `<title>`

**Repository:** `<group/project>`
**MR:** <url>
**Branch:** `<source>` → `<target>`
**HEAD at review:** `<sha>`
**Author:** `<author>`
**Review date:** <date>
**Scope:** <n> files, +<adds> / −<dels>
**MR state:** `<state>`, `hasConflicts: <bool>`, head pipeline `<id>` = `<status>`
```

---

## 0. What was actually verified

A table. This section is the difference between a review and an opinion, and it lets the reader calibrate how much to trust the rest.

```markdown
| Check | How | Result |
|---|---|---|
| Branch builds | `mvn ... compile` | BUILD SUCCESS |
| New tests | `mvn -Dtest=... test` | 12/12 green |
| Cost | surefire `time=` attributes | +6.5 s per Python invocation |
| Containment check | `jshell` + `Path.startsWith` | ✅ component-wise, safe |
| Integrity | downloaded tarball, SHA-256 | matches manifest |
| Conflicts | `git merge-tree --write-tree` | 2 conflicting files |
| Prior reviews | `gitlab-mr-notes-list` | 0 human comments |
```

Follow it with an explicit limitation line, always:

> Limitation: an end-to-end run against PostgreSQL was not possible (daemon unavailable), so the schema concern is not asserted anywhere in this report.

---

## 1. Verdict

One of:

- **Request changes** — something must change before merge.
- **Approve with comments** — mergeable, but the comments matter.
- **Approve** — nothing blocking.

Then one short paragraph of reasoning — the *why*, not a restatement of the findings.

Then a blockers table and an "important" list:

```markdown
### Blockers
| # | Problem | Where |
|---|---|---|
| B1 | ... | `File.java:56` |

### Important (not blockers, but in this PR)
- ...
```

A blocker is a defect that will hurt in production or prevents the merge. Be strict about this distinction: if everything is a blocker, nothing is.

---

## 2. Blockers in detail

One subsection per blocker. Each contains:

- the offending snippet, quoted with its `file:line`;
- why it is broken, in mechanism terms (what the framework does, what the runtime does);
- the consequence table — the two or three ways this actually bites at runtime;
- the fix, ideally as a small sketch.

Write the consequence like a scenario, not an adjective: "if a JS script runs first in the JVM, the shared engine pins the permissive configuration; the Python context then fails" beats "there is a configuration hazard".

---

## 3. Code smells

A table. Three columns, and the third one is the point:

```markdown
| Location | What is wrong | What I would do |
|---|---|---|
| `Foo:37` | eager init at startup, needed rarely | lazy `computeIfAbsent` |
```

Order by consequence, not by line number. See `code-smells.md` for the categories.

---

## 4. Security

Split explicitly into what is **protected** and what is **not**. The "protected" half matters as much as the other: it tells the author which of their defences you checked, so they do not have to guess whether you missed them or approved them.

```markdown
### Properly protected (verified)
- <mechanism> — <how I know>

### Not protected (important)
1. <gap> — <what an attacker gets>

### Supply chain and process
- <scanner coverage, gate thresholds, registry policy>
```

If a scanner will produce false positives on this MR, say so here. That is a gift to whoever runs the next security scan.

---

## 5. Performance

Only when the diff plausibly changes cost. Include **numbers**, from surefire, from a benchmark, or from a size/complexity argument. "This feels slow" is not a finding; "+6.5 s per invocation, measured" is.

---

## 6–8. Recommendations, smaller remarks, appendix

- **Recommendations** — a numbered list the author can follow, each item independently actionable and ordered by importance. Explain the reasoning where the fix is non-obvious.
- **Smaller remarks** — items below the smell threshold: naming, consistency, unrelated changes bundled in, hard-coded values duplicated across files.
- **Appendix** — a `file:line` map of everything the review covered. It proves coverage and lets a reader jump straight to a point without re-reading the review.

---

## 9. Next steps

A tickable checklist that doubles as the exit condition for the review:

```markdown
- [ ] Rebase, resolve conflicts
- [ ] B1: unify the sandbox builder; add the cross-language boundary test
- [ ] B3: fix the doc snippet
```

End with a statement of what was and was not done, because it is not obvious:

> No inline comments were posted to the MR — only this report. No merge was performed.

---

# Writing notes

**Cite, always.** `File.java:57` or it did not happen.

**Verification beats rhetoric.** Prefer "fails; reproduced with X" over "this is risky".

**Give the fix.** For each finding, aim for the smallest change that removes it, named rather than described: "extract to `setDataset(name, bytes)`".

**Do not pad.** A review that lists twenty trivialities and misses one blocker teaches the team to skim. If a smell does not change a decision, it can go in §7 or nowhere.

**Separate observation from recommendation.** "The constructor takes eight parameters" is an observation; "extract a `ScriptRuntime`" is a recommendation. Mixing them makes both weaker.

**Credit good work.** Naming what was done well (XXE hardening, `toRealPath()`, a read-only FS) is not politeness — it is how the author learns which of their instincts to keep.

**Language.** Keep the artifact in one language. Chat summary and file should match the user's request; rewrite the file rather than translating fragments inline.
