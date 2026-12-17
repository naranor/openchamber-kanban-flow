---
name: mr-code-review
description: Review a GitLab merge request with two independent reviewer agents running in parallel — one following the mr-code-review-ubob method, one following the mr-code-review-faul method — then merge their findings into a single deduplicated report that labels every item ALL (found by both) or SINGLE (found by one reviewer only). Use when the user asks for a merge request review / code review / security review of an MR, "посмотри merge request", "сделай ревью кода", a pre-merge gate, or a second opinion — and especially when they ask for two reviewers, a cross-check, a consensus or a merged/summary report. Not for local uncommitted edits that are not a merge request.
license: MIT
---

# Mr Code Review

I am running a review of MR <URL> with two independent reviewer agents in parallel:

- **Reviewer A** follows the `mr-code-review-ubob` method.
- **Reviewer B** follows the `mr-code-review-faul` method.

Each reviewer works in its own child session with a fresh context and returns a standalone report.
When both are done, I merge their findings into one report in which **every item is labelled by
provenance**:

| Label | Meaning | What the reader should do |
|---|---|---|
| **ALL** | Both reviewers found it independently | Highest confidence. Not necessarily the highest severity — two reviewers can agree on something minor. |
| **SINGLE** | Only one reviewer found it | Lower confidence, **not** lower value. This is where the unique findings live. Judge it on its merits. |

The two labels answer *"does anyone else see this?"*, not *"how bad is it?"*. Severity is a separate
axis (**Blocker / Critical / Major / Minor**), and the report shows both, because they are the two
things a reader needs and they are frequently confused.

---

## Why two reviewers, and why in parallel

Two independent methods disagree in useful ways:

- One reviewer reads the diff and its neighbours; the other indexes the whole repository first.
- One verifies supply-chain integrity of vendored code in depth; the other is stronger on
  duplicated policy, boundary leaks and which framework behaviour the guard relied on.
- A finding in one and not the other is a **question about coverage**, and the merged report asks it
  out loud instead of smoothing it away.

Running them **in parallel** matters: neither reviewer may see the other's report, because a reviewer
who reads a finding first will confirm it rather than test it. The parallel run also keeps the wall
clock at roughly one review instead of two.

Running them at all has a cost — tokens, time, and two reports to reconcile. Do not run both when the
user asked for a quick opinion; ask once and default to one.

---

## Step 1 — Prepare the shared facts once

Do the cheap reconnaissance **once, before** launching anything, and pass it to both reviewers. Other
behaviour is not shared — this is only to stop two agents cloning the same repository and reading the
same ticket twice.

```powershell
# One clone in a shared scratch directory, both reviewers read from it
git clone --filter=blob:none --no-checkout <repo> .tmp/<slug>-review
cd .tmp/<slug>-review
git fetch origin "refs/merge-requests/<iid>/head:mr<iid>"
```

Collect and write to a short `brief` string in the prompts:

- MR title, author, target branch, head SHA, base SHA.
- `hasConflicts` / `mergeStatus`, pipeline ID + status.
- The linked ticket key.
- Where the checkout lives.
- **What each reviewer must not re-derive.**

Do not run the build, the security checks or the tests once "for both". Those are each reviewer's
job, and duplicated verification is the point — if both independently confirm the XML parser is
hardened, "ALL" means something.

### Safety rules that apply to this whole skill

- **Never merge the MR.** Not for either reviewer, not by me, not with auto-merge, unless the user
  asks for that specific merge in that specific message. Approval of the review is not approval to
  merge.
- **Never create tickets or pages**, or push to the author's branch, without explicit approval.
- **Posting MR comments** is allowed but ask first — two reviews produce a lot of visible text, and it
  is better to post the merged report than two raw ones.
- Reviewers are told to be **read-only** except for their own report file.

---

## Step 2 — Launch both reviewers in parallel

Launch both in **one** turn so they actually overlap. Each gets a self-contained prompt, because a
child session starts with fresh context.

```
subagent(agent: "general", description: "MR review — ubob", prompt: "<prompt A>")
subagent(agent: "general", description: "MR review — faul", prompt: "<prompt B>")
```

Both calls return immediately with a session ID; the reports arrive later as `<subagent>` messages.

### Prompt template

Fill the shared facts, then append the reviewer-specific block. Keep the prompts near-identical in
shape — the difference must be the **method**, so that a disagreement is attributable to the method
and not to different instructions.

```
You are one of two independent code reviewers of a GitLab merge request. The other reviewer is
working in parallel with a different method and you will not see their report; do not try to
coordinate, and do not look for their output.

Load the skill "<SKILL_NAME>" with the skill tool and follow it as written for the whole review.
If you cannot load it, say so in the first line of your report and proceed with your own judgement.

Merge request: <URL>
Project: <group/project>
Branch: <source> -> <target>
Head commit: <sha>
Base commit: <sha>
Ticket: <KEY>
Checkout already prepared at: .tmp/<slug>-review  (branch ref: mr<iid>)
Pipeline: <id> <status>

Produce ONE standalone report in Russian ("<verdict>" / "<blockers>" / ...), as a markdown file at
.tmp/review-MR<iid>-<REVIEWER>-<method>.md and also as your final answer text.

The report must contain, in this order:
1. A verdict: Request changes / Approve with comments / Approve, with a one-paragraph reason.
2. "What was verified" — a table of checks actually run, and an explicit limitation line stating
   what you could NOT verify.
3. Findings, each with these fields on one line each:
   - ID (R-01, R-02, ...)
   - Severity: Blocker | Critical | Major | Minor
   - Location: file:line
   - What is wrong (mechanism)
   - How to fix
   a. Blockers
   b. Criticals
   c. Majors
   d. Minors
4. Code smells, as a table.
5. An appendix of what you never inspected.

Severity, applied strictly:
- Blocker — must change before merge: a broken security boundary, a container that cannot merge,
  a production failure, a document that will be copied into code.
- Critical — a real security or data-integrity problem, or a failure under realistic input, not
  necessarily blocking this merge.
- Major — will cause maintenance pain or a production incident under load; not a security boundary.
- Minor — naming, consistency, hygiene.

Rules:
- Do NOT merge the MR. Do NOT create Jira tickets or Confluence pages. Do NOT post MR comments.
  Do NOT push. Reading, building, and writing your own report file only.
- Every claim cites file:line.
- If you cannot verify something (no network, no build, no cluster), say so in the limitation line
  and do not assert it as a finding.
- Do not soften, do not pad, and do not invent findings to appear thorough. An honest short report
  beats a long speculative one.
- Answer in the user's language (Russian).

<REVIEWER-SPECIFIC BLOCK>
```

### Reviewer A block (ubob)

```
<SKILL_NAME> = mr-code-review-ubob

Emphasis: diff-first reading, then neighbours and callers; verify security mechanisms by enumerating
every construction site and diffing configuration field by field; path containment correctness
(Path.startsWith vs String); integrity of newly vendored code (download the tarball, compare hashes
to the manifest, read the bundle for what a parser should never do, and do NOT report a sanitiser as
an attack); concurrency and resource exhaustion; tests that cannot fail.
```

### Reviewer B block (faul)

```
<SKILL_NAME> = mr-code-review-faul

Emphasis: index the whole diff before reading it (size map, surface, reducer commands over the whole
REPOSITORY not just the diff, computed read order); then context — trace each new value to its sink
and each parameter to its input; duplicated policy, boundary leaks, inconsistent sibling contracts,
fragile guards that fail open, eager startup work, repeated construction in a hot path,
subject-grown constructors, docs whose snippets do not run, doc claims that do not match the
implementation. A finding needs mechanism + scenario + smallest fix, or it is a remark.
```

### If a reviewer dies or stalls

Relaunch only that reviewer, with the same prompt. If it fails twice, run the merged report with one
reviewer and say plainly in the header that Reviewer X did not produce a report — a report labelled
"single reviewer run" is still useful, a report that pretends to be two is not.

---

## Step 3 — Merge the two reports

Read both reports **in full** before writing anything. The merge is the deliverable; do not
concatenate.

### 3.1 Build the finding table

For each finding from either report, decide provenance by **the same defect**, not the same words:

- Same file+line and same mechanism → **ALL**.
- Same file, different line, same root cause → **ALL**, and say so (`Result.java:61` vs
  `Result.java:123` are one defect with two symptoms).
- One reviewer found the class, the other one instance → **ALL** for the class entry, keep the
  instance as detail under it.
- Same area, genuinely different defect → two entries, both **SINGLE**.

Be strict in both directions:

- Do **not** promote a single finding to ALL because it *feels* obvious.
- Do **not** demote an ALL because one reviewer phrased it more weakly.

### 3.2 Reconcile severity

Both reviewers assign a severity, so reconcile explicitly and record the disagreement:

| Reviewer A | Reviewer B | Merged |
|---|---|---|
| Blocker | Blocker | **Blocker** (ALL) |
| Blocker | Critical/Major | **Blocker** — the stricter wins, they saw the same mechanism |
| Critical | Major | **Major**, with a note: "A rated it Critical, B Major" |
| — | Blocker | **Blocker** (SINGLE) — one reviewer's blocker is still a blocker |

The stricter rating wins unless the two clearly describe different risks; when you downgrade, say why
in one clause. Never silently average.

### 3.3 Resolve contradictions before they reach the report

If A says a guard is correct and B says it is bypassable, that is **not** an "ALL, but..." — it is a
conflict that must be **verified** by me, once, with the cheapest available check (read the call
chain, run the `jshell` snippet, grep the second construction site). Then the report says which one
was right, and what the check was.

Do not ship a report containing "A thinks X, B thinks not-X" without a resolution. The reader is
paying for the resolution.

---

## Step 4 — Write the merged report

The shape below is the one the user asked for: blockers, criticals and majors, each marked
**ALL** or **SINGLE**. Save it to `.tmp/review-MR<iid>-merged.md`.

```markdown
# Ревью MR !<iid> — <title> (консенсус двух ревьюеров)

**Два независимых ревьюера, параллельно, без доступа к отчётам друг друга.**
- Ревьюер A — метод `mr-code-review-ubob`
- Ревьюер B — метод `mr-code-review-faul`

| | |
|---|---|
| MR | <url> |
| Ветка | `<source>` → `<target>` |
| HEAD | `<sha>` |
| Автор | @<user> |
| Тикет | <KEY> |
| Pipeline | <id> <status> |
| Merge status | <status> |
| Сессия A / B | `ses_...` / `ses_...` |

> **Summary.** <2–3 sentences: verdict, the one blocker that matters, and whether the two
> reviewers agreed or found disjoint problems.>

## Итог: <Request changes / Approve with comments / Approve>

| Severity | ALL | SINGLE | Всего |
|---|---|---|---|
| Blocker | <n> | <n> | <n> |
| Critical | <n> | <n> | <n> |
| Major | <n> | <n> | <n> |
| Minor | <n> | <n> | <n> |

<One paragraph of reasoning. Mention explicitly if a whole severity band exists only because of one
reviewer — that is a coverage observation, not a defect of the other reviewer.>

---

## Блокеры

| # | Источник | Severity | Проблема | Где |
|---|---|---|---|---|
| B1 | **ALL** | Blocker | <one line> | `File.java:64` |
| B2 | **SINGLE** (B) | Blocker | <one line> | `File.java:31` |

### B1 — <title> — **ALL**
```<lang>
<the offending snippet>
```
**Механизм.** …
**Последствие.** <a scenario>
**Исправление.** <the smallest change>
> A и B пришли к этому независимо; формулировки различались (<как именно>).

### B2 — <title> — **SINGLE** (ревьюер B)
<same four parts, plus one sentence on why the other reviewer plausibly missed it — was it outside
their emphasis, or in a file they did not open? Say "не проверял <файл>" rather than "пропустил".>

---

## Критикалы (Critical)
<same table + details>

## Мажоры (Major)
<same table + details>

## Миноры (Minor)
<a table only — these do not need a subsection each>

---

## Расхождения между ревьюерами
| Тема | A | B | Как решено |
|---|---|---|---|
| <file:line> | Blocker | Major | Проверено: <что сделал>. Верно: A. |

---

## Что проверено и что нет
| Проверка | Кто | Результат |
|---|---|---|
| Сборка | | |
| Тесты | | |
| Новая библиотека / целостность | | |
| Контейнер / merge-tree | | |
| **Не проверено:** <...> | | |

## Заметки о покрытии
- Что нашёл **только A** и почему это правдоподобно: …
- Что нашёл **только B** и почему это правдоподобно: …
- Что нашли оба и в каких формулировках: …

## Дальнейшие шаги
- [ ] B1 …
- [ ] B2 …
```

### Writing rules for the merged report

- **Lead with the summary**, because a merged report has two authors' worth of content and the
  reader needs the conclusion first.
- **Label every row** `ALL` / `SINGLE` — in the table *and* in each subsection heading, so a reader
  who scans only headings still gets provenance.
- **Name the reviewer** on every SINGLE, so the reader can go and read that reviewer's full report.
- **A SINGLE finding is not weaker evidence.** Say explicitly in the coverage notes that SINGLE means
  "one reviewer only", not "probably wrong".
- **Do not delete a SINGLE finding to make the report tidier.** If you think it is wrong, resolve it
  (§3.3) and say so.
- **Keep both reviewers' good-work credits** — they tell the author which instincts to keep.
- **One language throughout.** The report is in Russian because the user asked for it that way; the
  reviewer sessions' own files stay in whatever they produced, and the merged file is self-contained.

---

## Step 5 — Deliver, then stop

In the chat reply, give:

1. The verdict and the blocker count, by label (`ALL` / `SINGLE`).
2. A short table of blockers only — the criticals and majors live in the file.
3. The path of the merged report and the two raw reports.
4. **An explicit statement of state:** whether any MR comment was posted, whether the MR was merged
   (no), what was not verified.

Use an `openui-lang` block for the provenance summary — it is exactly the "values across items" case.
Fill the numbers from the merged report; keep the label wording (`нашли оба` / `нашёл один`), because
it is what the user asked to see:

```openui-lang
root = Stack([verdict, provenance, note])
verdict = Callout("Request changes — 2 блокера (1 нашли оба ревьюера, 1 только ревьюер B).", "error")
provenance = Table(["Severity", "Нашли оба (ALL)", "Нашёл один (SINGLE)", "Всего"], [["Blocker", "1", "1", "2"], ["Critical", "2", "0", "2"], ["Major", "3", "4", "7"], ["Minor", "1", "5", "6"]])
note = Callout("**SINGLE** значит «нашёл только один ревьюер», а не «вероятно, ошибочно». Это наблюдение о покрытии метода, а не приговор находке.", "info")
```

Keep the labels `ALL` / `SINGLE` in the report body, and translate them in the chat block as above if
the user writes in Russian.

Then offer, without doing it:

- post the merged blockers as inline MR threads (needs the user's go-ahead);
- file a Jira ticket for a deferred item (propose the text first);
- re-run one reviewer on a specific area where the report looks thin.

Never merge. Never create a ticket unprompted.
