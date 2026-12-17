# Code smell catalogue for reviews

A smell is a structure that makes the *next* change more dangerous than it should be. It is not a bug today; it is where the bug will be written later.

For each family: what it looks like, why it matters, and what to suggest. The examples are drawn from real reviews so the patterns are recognisable, not hypothetical.

---

## 1. Boundary leaks

The value crosses a module boundary without being validated, so every downstream consumer must validate it — and one of them will forget.

**Looks like:** a record/POJO carrying `integrationPackage`, `version`, `iteration` with no constraints, which is then concatenated into a filesystem path in three different places, each with a different (or missing) guard.

**Why it matters:** the guard count is the bug count. Three consumers means three chances to get `..` handling wrong, and they will diverge.

**Ask:** *where is this value validated, and is that the same place for every consumer?*

**Suggest:** validate once at construction (a compact record constructor, a factory, a value object) and make the illegal state unrepresentable. Alternatively, a single `resolveInside(base, relative)` helper that every consumer is required to call — but prefer the value object, because a helper can be bypassed and a constructor cannot.

---

## 2. Duplicated policy

The same decision written out in two places. The next change updates one.

**Looks like:**

```java
Context.Builder builder = lang == PYTHON ? provider.pythonBuilder() : Context.newBuilder();
// ... 12 lines later ...
if (lang == PYTHON) { addPythonBits(context); }
```

**Why it matters:** this is not just duplication for maintainability — the two branches have *different security properties*. The branch nobody tested is the one with no sandbox.

**Ask:** *if a third language is added tomorrow, how many places must be edited? How many of them will be missed?*

**Suggest:** a `switch` returning a fully configured builder, or a `Map<Key, Supplier<Builder>>`. The policy then has one home, and "which branch did I forget" becomes a compile-time question.

---

## 3. Inconsistent contracts between siblings

Two adjacent methods that handle the same edge case differently.

**Looks like:**

```java
public void setA(String json) {
  if (json == null || json.isEmpty()) { log.debug(...); return; }   // silently ignores
  this.a = json.getBytes(UTF_8);
}

public void setB(String datasetType, String json) {
  datasets.add(new BinaryContent(datasetType, json.getBytes(UTF_8)));  // NPE on null
}
```

**Why it matters:** the caller cannot predict behaviour, so every caller writes defensive code, and the 500s appear only on the path nobody tested.

**Ask:** *what does each public method do with null? With empty? Are the answers the same, and is that intentional?*

**Suggest:** pick one contract and apply it to the whole surface: either `requireNonNull` + documented `IllegalArgumentException`, or well-defined silent no-op. Then count the difference — one line each.

---

## 4. Fragile cleverness

A guard whose correctness depends on an invariant nobody wrote down.

**Looks like:** `path.startsWith(directory)` — correct for `java.nio.Path` (component-wise), dangerous on `String`. Or a `toRealPath()` guard that also throws `NoSuchFileException` for a legitimate missing file, so the error path never reaches the guard.

**Why it matters:** it survives exactly until someone changes the type or the call order, and it fails open.

**Ask:** *what happens if the caller passes a symlink / a relative path / a nonexistent file? Show me.*

**Suggest:** either make the invariant explicit with a comment and a test, or replace the cleverness with the boring version. When unsure, **run it**: a two-line `jshell` check settles it permanently.

---

## 5. Leaky abstraction in a public API

A name that promises one thing and delivers another.

**Looks like:** `getFirstChild()` that can return a whitespace text node; `getChildNodes()` documented as live but returning a snapshot; a `String[]` where the caller expected a list-like object.

**Why it matters:** the API is consumed by people writing business logic at speed. The first thing they do is `getFirstChild().getAttribute(...)` and get an NPE on an irrelevant tag.

**Ask:** *what does this return for `<a>\n  <b/>\n</a>`? Is that what the name suggests?*

**Suggest:** rename or filter (`getFirstElementChild`), and put the surprising case in the docs with the exact shape.

---

## 6. Silent failure

An error path that swallows the information the operator needs, or reports information the operator should not see.

**Looks like:** `catch (Exception e) { log.debug("ignored"); }`; a raw stack trace returned in an HTTP 500; `UncheckedIOException` carrying a Java stack into a script author's error message.

**Ask:** *when this fails in production at 03:00, what does the operator see? Is it enough to act on? Is it too much to be safe?*

**Suggest:** a domain exception with a message that names the input, the cause preserved for the log, and nothing internal in the response.

---

## 7. Eager work at startup

Initialisation that costs time or memory on every boot for a feature that is used rarely.

**Looks like:** `@PostConstruct` reading 78 KB of JS into memory and unpacking a virtual filesystem, on every start, though only three of fifty scripts need it.

**Ask:** *what is the cost per pod start, multiplied by the number of restarts and replicas?*

**Suggest:** lazy, memoised initialisation (`DoubleCheckedLocking` is in the JDK as `Supplier` + holder, or `@Lazy`, or a `ConcurrentHashMap.computeIfAbsent`). Measure before and after.

---

## 8. Repeated construction in a hot path

An object rebuilt per call although it is immutable and reusable.

**Looks like:** a `Transformer` created on every `toXml()`, a `Pattern` compiled inside a loop, a `SimpleDateFormat` allocated per record (and unsafe anyway).

**Ask:** *how many times per request / per second?*

**Suggest:** build once in the constructor or a static initialiser — unless the construction is *deliberately* per-call for thread safety, in which case say so in a comment, because the next reader will "optimise" it away.

---

## 9. Subject-grown constructors

A constructor that accumulates one parameter per feature.

**Looks like:** eight parameters, six of them collaborators, three of them rarely used.

**Ask:** *which of these parameters are ever used together?*

**Suggest:** group the ones that always travel together into a named collaborator (`ScriptRuntime`), or split the class. The test for "should this be a parameter" is whether the class can do its job without it.

---

## 10. Copy-paste with a twist

Near-identical blocks where one copy was edited and the other was not.

**Looks like:** the same three-line `removeIf` + `add` in five methods; two nearly identical `resolve()` implementations, one of which has the containment check.

**Ask:** *diff the two copies. What is different, and was that intentional?*

**Suggest:** extract to a named private method. The name is the documentation: `setDataset(name, bytes)` states the semantics that five `add`/`removeIf` pairs only imply.

---

## 11. Unrelated change bundled in

A version bump, a formatting sweep, or a fix for another ticket inside a feature MR.

**Why it matters:** it hides the real change in review output, complicates the revert, and can mask a conflict.

**Ask:** *is this needed for the feature? If not, which ticket does it belong to?*

**Suggest:** move it to its own commit, or at minimum call it out in the description.

---

## 12. Configuration duplicated across files

The same literal in two languages or two build files, kept in sync by luck.

**Looks like:** `resourceDirectory: "GRAALPY-VFS/com.netcracker.mano.cm/cm-network-data-processor"` in both `pom.xml` and a Java constant.

**Ask:** *if one changes, how do we find out?*

**Suggest:** a single source of truth (generated constant, system property threaded from the build, or at minimum a comment pointing at the other location).

---

## 13. Tests that cannot fail

A test that passes whether or not the feature works.

**Looks like:** each new language tested in its own run, so an interaction bug is invisible; a test that asserts no exception is thrown; a mock that replaces the very code under review.

**Ask:** *what change to the production code would make this test red? If the answer is "none", the test is decoration.*

**Suggest:** a test that exercises the **boundary** — both languages in one JVM, in the order that breaks; an assertion that the forged input is *rejected*, not merely handled.

---

## 14. Documentation that cannot be typed

A snippet in the docs that does not compile or run.

**Looks like:** `port.getChild("description")..getTextContent()`; an example that assumes a non-null child while the prose above says the call may return null.

**Why it matters:** documentation is executed by readers. Its errors are reproduced into production code and then blamed on the library.

**Ask:** *type this into the real API. Does it run? Does the prose match what it does?*

**Suggest:** fix the snippet, and add the realistic negative case (`null` child) that the docs currently avoid.

---

## How to use this list

Do not walk all fourteen families for every review. Use them as lenses while reading the diff, then promote the ones that fire into the report.

Ranking rule: a smell becomes a **blocker** only if it removes a safety property; it becomes **important** if it will cause a production failure; everything else is a remark. When in doubt, it is a remark — the review's credibility comes from the blockers being indisputable.
