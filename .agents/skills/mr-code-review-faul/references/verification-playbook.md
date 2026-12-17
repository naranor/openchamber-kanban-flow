# Verification playbook

Everything in this file turns "this looks wrong" into "this fails" or "this is fine". Both outcomes
are worth more than an opinion, and only one of them is usually available.

Run the phases in order. Stop when the marginal check stops changing your verdict.

---

## A. Build and test

```powershell
mvn "-DskipTests" "-Dmaven.test.skip=true" compile
mvn "-Dtest=NewTest" "-DfailIfNoTests=false" test
```

PowerShell splits `-Dfoo=bar` on the `=` unless quoted. Quote every flag.

### Decide whether the build is worth the time

| Situation | Do |
|---|---|
| Build needs internal Artifactory, you are off-network | Run once online to warm the cache, then `-o`; if still impossible, **say so** and mark perf/behaviour findings unverified |
| New tests exist | Run exactly them — a failure there is the strongest possible finding |
| No new tests, only refactor | Run the touched test classes; watch for tests that were *deleted* |
| Vendored blob added | `dependency:tree` + the integrity recipe in `findings-taxonomy.md §7` |

### Mine surefire for numbers

`target/surefire-reports/TEST-*.xml` carries a `time=` per test case. That is how a perf claim
becomes evidence:

```powershell
Get-ChildItem target/surefire-reports -Filter TEST-*.xml |
  ForEach-Object { [xml]$x = Get-Content $_; $x.testsuite.testcase |
    Where-Object { [double]$_.time -gt 0.5 } |
    Select-Object @{n='t';e={[double]$_.time}}, @{n='name';e={$_.name}} } |
  Sort-Object t -Descending | Select-Object -First 15
```

Compare against the **pre-MR** run if you can get one (`git stash` / a second clone at `$base`). A
test that went from 0.2 s to 6.7 s is the Python-embedding startup cost, measured.

If you cannot get a baseline, do not invent a delta. Say "no baseline" and argue from structure
(per-request factory creation × N nodes).

### Ask what a passing test proved

| Test shape | What it proves | What it does not |
|---|---|---|
| Each language exercised in its own run | each works alone | they work **together**; a shared-engine policy conflict is invisible |
| Asserts no exception thrown | the happy path completed | that the value is correct |
| Mock replaces the code under review | the mock works | anything about production |
| `doAnswer(...)` without `verify` | nothing | that the answer ever ran |
| Only the sandboxed call is tested | the sandbox | the sibling call site without the sandbox |

---

## B. Reproduce the merge situation

`hasConflicts: true` in the MR metadata is a hint, not evidence.

```powershell
git fetch origin
git merge-tree --write-tree origin/master <mr-sha>
```

Output: the resulting tree OID on success, or conflict markers naming the paths. It does not touch
your working tree.

**Also diff the shared version pins.** A branch carrying `stubs.version` drift, or a `common` module
at a different version than master, is two findings at once: it conflicts, and a "fix" may compile
against an API that no longer exists on master.

```powershell
git diff origin/master <mr-sha> -- pom.xml '**/pom.xml' |
  Select-String '^[+-].*(version|artifactId)'
```

---

## C. Verify each security mechanism

The rule: **for every mechanism in the diff, answer "what exactly does it protect, and how do I
know?"** If the answer is "it is there", you have not verified anything.

### C.1 Enumerate all construction sites and diff them field by field

The single most common bypass. Build the list from the reducer (§Phase 1), then table them:

| Site | `allowHostAccess` | `allowIO` | `allowNativeAccess` | `allowCreateThread` | `allowPolyglot` |
|---|---|---|---|---|---|
| `pythonContextBuilder` | `EXPLICIT` (but **overridden** by caller) | custom RO FS | false | false | NONE |
| `Context.newBuilder()` for JS | caller's — wider | default | default | default | default |

Two rows that differ = a finding, even if each row looks reasonable alone.

Then ask the second question nobody asks: **who wins?** A factory that returns a hard-restricted
builder which the caller immediately re-configures is not a sandbox — it is documentation.

### C.2 Check the error path, not just the success path

For each guard ask: *can the caller reach the guard with a failing input?*

```java
Path dir = Path.of(base, user).toRealPath();   // throws NoSuchFileException for a missing file
Path f   = dir.resolve(rel).toRealPath();      // also throws
if (!f.startsWith(dir)) throw ...;             // never reached for "file not found"
```

Two consequences to report: (a) "not found" and "outside the directory" are indistinguishable unless
you catch their exception types separately; (b) if the guard's exception type is caught by a broad
handler upstream, the failure mode is undefined.

### C.3 Settle a doubt with `jshell`, not with prose

When you find yourself writing "this may be unsafe", stop and run it. Thirty seconds beats a
sentence you have to hedge.

```powershell
"Path.of(\"/t/ndp-1\").toAbsolutePath()" | jshell -
```

Things worth settling once (these outputs were run, not recalled):

```java
"/tmp/ndp-python-123evil".startsWith("/tmp/ndp-python-123")            // true  — string prefix, UNSAFE
Path.of("/tmp/ndp-python-123evil").startsWith(Path.of("/tmp/ndp-python-123"))
                                                                        // false — component-wise, safe
Path.of("/a/x").resolve("../..").normalize()                            // parent of /a — lexical only
Path.of("/a/definitely-not-existing").toRealPath()                      // NoSuchFileException
```

The first pair is the whole point: on a temp-directory name (`createTempDirectory("ndp-python-")`)
a **String** guard happily accepts a sibling directory whose name merely starts with the same
characters, while a `Path` guard rejects it. If a review turns on which one a size check uses,
run it — do not reason about it.

Record the result in the report ("component-wise, safe") so it never gets re-litigated.

### C.4 Check the override chain

Grep for the policy field and read every assignment:

- A `HostAccess` built in a factory and rebuilt by the caller.
- A `FileSystem` set, then wrapped by something that re-grants access.
- A `setFeature` on a factory that the next line replaces with another factory.
- A security config class with a default that the Spring profile overrides.

---

## D. Measure cost instead of describing it

Only when the diff plausibly changes cost — a new runtime, a per-call factory, a new parser, a bigger
payload.

Sources of real numbers, in order of preference:

1. **Surefire `time=` delta** vs pre-MR (the strongest, and cheapest).
2. **The diff itself**: `new TransformerFactory` inside a method that runs once per node × 5 000
   nodes = 5 000 SPI lookups. State the multiplication explicitly.
3. **A size argument**: "this copies the whole document per appended branch, in a loop over every
   branch ⇒ O(n·m)".
4. **A startup log** from a sibling environment, if one is available.

Never write "this feels slow". Write the multiplication, or drop it.

---

## E. Verify documentation by executing it

Docs are code because people copy them.

1. **Every snippet** — does it run against the new API? The double-dot
   `getChild("description")..getTextContent()` is a real example found this way.
2. **Every prose claim** — "returns an empty string when missing" next to an example that would throw
   is a defect: the reader trusts the prose.
3. **Every name in a table** — a method in the docs that is not `@Export`ed, or is exported in one
   entry point and not another, is a doc lie with a stack trace attached.
4. **Every security claim** — "external XML resources are not loaded" must map to an actual
   `ACCESS_EXTERNAL_*=""`. Check that the *stated* protection list matches the *implemented* list.
   A gap between them (DOCTYPE blocked, XInclude not) belongs in the report as a one-line finding.

---

## F. What cannot be verified — and what to do with it

| Blocker | Honest handling |
|---|---|
| No Artifactory / no network | No build. Report compile-perf claims as structural, not measured. |
| No cluster / no DB | No e2e. Do not assert runtime behaviour you could not run. |
| No access to a Graal version to test interop inheritance | Keep the finding, but state which behaviour you relied on and ask the author to confirm it experimentally. |
| Cannot reproduce a scanner result | Do not report it. Mention the scan ran, and that you could not check its findings. |

Write one explicit line in the report:

> **Limitation:** the project was not built (no Artifactory access from this machine). Security
> findings are asserted from code structure; the performance note in §5 is a multiplication, not a
> measurement.

That single line is what makes the rest of the report trustworthy.
