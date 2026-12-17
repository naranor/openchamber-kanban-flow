# Findings taxonomy — what to look for, by domain

Two catalogues in one file, because they meet in the report:

- **Part I — security**: the ordered catalogue of surfaces and the classic ways each is bypassed.
- **Part II — smells**: refactoring-catalog structures that make the *next* change dangerous.
- **Part III — triage table**: symptom in the diff → the first thing to check.

Do not walk every item. Skim the headings before reading code — they are the lenses — and promote
whatever fires.

---

# Part I — Security

## 1. Untrusted execution and sandboxes

Applies to GraalVM/Polyglot, Nashorn, JSR-223, plugin loaders, rule engines, template engines,
expression languages.

**The question is never "is there a sandbox?" It is "what exactly does it cover, and can I construct
an object that bypasses it?"**

### 1.1 Cross-site coverage
Enumerate **every** construction site and diff the config field by field (§C.1 of the playbook). A
guard in one builder and a bare `newBuilder()` in another is a bypass, not an optimisation.

### 1.2 Override chains
A restrictive builder that the caller immediately re-configures with a wider policy is worse than no
policy: it reads as protection. Search for the second assignment.

### 1.3 `allowAccessInheritance(true)` — the self-defeating flag
With `HostAccess.newBuilder().allowAccessAnnotatedBy(Export.class)`, `allowAccessInheritance(true)`
broadens reach to **inherited public methods**, including `java.lang.Object.getClass()` and every
public superclass member. That defeats the `@Export` model and gives a bridge to reflection
(`getClass().getClassLoader()` etc.).

This is the highest-value check in the catalogue because it *looks* like a convenience flag and
behaves like `allowAllAccess` for reflection. Verify experimentally if you can; if not, report it
with the mechanism and ask for confirmation.

### 1.4 Multiple languages, one engine
When two language runtimes are on one classpath, per-context restrictions may have to be identical
across all contexts of an engine. If they are not, the second context either fails (visible bug) or
silently inherits the weakest configuration (vulnerability). Passing `allowCreateThread(false)`
in one place and nothing in the other is exactly this case.

### 1.5 Filesystem and network from the guest
- `allowIO(IOAccess.NONE)` where nothing is needed.
- Custom `FileSystem`: does the containment selector compare **paths component-wise**? Does it
  decorate in the intended order (`newDenyIOFileSystem` → `Selector` → `allowInternalResourceAccess`
  → `newReadOnlyFileSystem`)? Is **any** wrapper reachable from the guest more permissive than the
  innermost one?
- A documented "external resources are not loaded" that sits next to a `FileSystem.newDefaultFileSystem()`
  is the finding, regardless of what the doc says.
- A helper that reads a file **on behalf of** the guest (`readTemplate(path)`) is a filesystem
  surface even when `allowIO` is closed. Check its containment: `toRealPath()` before `startsWith`,
  guard on the **resolved** path, guard on the **base** too.

### 1.6 Resource exhaustion
A sandbox that can be made to allocate without bound is a DoS, not a boundary.
- Statement/AST/heap/output limits on the guest.
- An exported parser fed unbounded input (XML bombs, deep nesting, quadratic regex).
- **Guest-controlled XPath**: `FEATURE_SECURE_PROCESSING` bounds the expression budget but not
  backtracking such as `//a[//b[//c]]`. On a 50 MB device config, `//*//*//*` burns CPU.
- Guest-controlled **DOM edits** (`importNode(…, true)` + `appendChild` in a loop) are O(n·m).

## 2. Path handling

- Trace each component to its input: HTTP body, MQ message, DB, config.
- Which of `..` rejection, `normalize()`, `toRealPath()`, `startsWith()` is applied to **which**
  component? A guard on `file` but not on `version`/`iteration`/`integrationPackage` protects nothing.
- `Path.startsWith` = safe; `String.startsWith` = unsafe without a separator (`/tmp/a` vs `/tmp/ab`).
- `toRealPath()` (resolves symlinks, demands existence) vs `normalize()` (lexical, symlink-blind).
  Prefer the former for containment, but note it changes the "file not found" error.
- **TOCTOU**: between `toRealPath()` and the read, a symlink can be swapped if the directory is
  writable by another party.
- Temp directories: cleanup on `@PreDestroy` only; look for `createTempDirectory` and check whether an
  `OOMKill` leaves garbage forever.

## 3. XML, XPath, YAML, deserialization

### XML (every one of these is a real finding when missing)
| API | Must have |
|---|---|
| `DocumentBuilderFactory` | `FEATURE_SECURE_PROCESSING`, `disallow-doctype-decl`, `ACCESS_EXTERNAL_DTD=""`, `ACCESS_EXTERNAL_SCHEMA=""` |
| XInclude | `xinclude/fixup-base-uris=false` when DOCTYPE is closed but XInclude is not |
| `TransformerFactory` (serialising) | `ACCESS_EXTERNAL_DTD=""`, `ACCESS_EXTERNAL_STYLESHEET=""` |
| `SchemaFactory` / `Validator` | `ACCESS_EXTERNAL_*=""` |
| StAX `XMLInputFactory` | `SUPPORT_DTD=false`, `IS_SUPPORTING_EXTERNAL_ENTITIES=false` |

Do not accept `disallow-doctype-decl` as a complete answer: it kills XXE and billion-laughs, **not**
XInclude and not XPath complexity.

**Policy duplication is the smell to name**: the same four settings copied into a third parser is a
future parser missing them. One `XmlSecuritySettings` holder.

### Exception surface
A parser that reports raw `SAXParseException` (absolute path, line/column of an internal file) to a
remote caller leaks internals. A message that names only tag names is fine.

### Other deserialization
`ObjectInputStream`, `readObject`, Jackson default typing (`@JsonTypeInfo(use=Id.CLASS)`), SnakeYAML
`Constructor` instead of `SafeConstructor`, `yaml.load` without `SafeLoader`.

## 4. Injection

- **Shell**: `Runtime.exec(String)`, `ProcessBuilder(str)`, `bash -c`.
- **SQL**: concatenation/`format`, raw queries with interpolation.
- **Template**: user content rendered server-side.
- **Log**: `\r\n` forging; `${jndi:}` on Log4j 2.14.x-era surfaces; full request bodies with tokens.
- **Regex**: input interpolated into a pattern (ReDoS); a **user-supplied pattern** is a gadget.

## 5. Authn / authz

New endpoint → what secures it: framework filter, gateway, annotation, or nothing? Bypass lists,
`permitAll`, new scopes. IDOR: an ID from the request fetched without ownership/tenant check.

## 6. Secrets, logs, error surface

- New log lines: tokens, passwords, connection strings, personal data, whole payloads.
- `e.getMessage()` or a stack trace in a response body.
- A new config key defaulting insecure: `""`, `*`, `true`, `permitAll`.
- **CI TLS weakening**: `PIP_TRUSTED_HOST`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, `curl -k`,
  `--insecure`, `<repository><...><checksumPolicy>ignore`. The usual intent is "trust this mirror";
  the usual effect is "trust anything".

## 7. Supply chain

- New dependency: plausible coordinate, **pinned** version, transitive baggage reasoned about.
- Vendored blobs (minified JS, wheels, jars): is there an integrity manifest, and does it **verify**
  against a freshly downloaded artifact? A `BUNDLED-DEPENDENCIES.json` with per-module `sha256` and a
  `sourceVerification` note is excellent — say so, then check the `.map`/source files are not shipped
  in the artifact for no reason.
- Internal mirror vs public registry: does the build pull from a **staging** index into a production
  build? pip picks the highest version, not the first index — so staging can win over release.
- `-SNAPSHOT` dependencies added or bumped inside a feature MR: unrelated scope, unrepeatable builds.
- Licences: a new bundled library is also a licence exposure.
- Scanner coverage: what does the SAST/DTrust gate actually fail on? `MAX_CRITICAL_ISSUES=-1`,
  `approve.build.fail=false`, `-fn` all mean the gate never fails.

## 8. Concurrency

Mutable state on a singleton; `Map`/`List` fields appended to per request; non-thread-safe parsers
(`DocumentBuilder`, `SimpleDateFormat`, `javax.xml.xpath.XPath`) shared or passed between wrappers;
lazy init not safely published; unbounded executors; `synchronized` around I/O or guest code.

**The subtle one:** a wrapper that hands the *same* non-thread-safe engine object to every node it
creates, so two nodes of one document share an `XPath`. Today a `allowCreateThread(false)` protects
it; tomorrow it does not.

## 9. Crypto

MD5/SHA-1 for integrity, DES/RC4, ECB, fixed IV/salt, `Math.random` for tokens, non-constant-time
secret comparison, weakened TLS (see §6).

## Reviewing a security fix

A partially fixed vulnerability is worse than an unfixed one — it is assumed closed.

- Write down the exact attack that was fixed.
- Is there a regression test that **fails without the fix**? A test green before and after proves nothing.
- Does it close the **class** or one instance? A second call site with the same shape is still open.
- Applied to every branch/backport?

---

# Part II — Smells (refactoring lenses)

A smell is not a bug today; it is where the next bug will be written. For each, the useful output is
**the smallest change that removes it**.

### S1. Boundary leak
A value crosses a module/layer/API boundary unvalidated; each consumer re-validates differently, and
one forgives. *Look:* `record ResolvingParameters(String a, String b, String c)` fed into
`Path.of(base, a, b, c)` in three places. *Fix:* validate at construction — make the illegal state
unrepresentable, not merely rejected.

### S2. Duplicated policy
The same decision written twice (`if (lang == PYTHON)`), often with **different security properties**.
*Count the edit sites*: "if a third language arrives tomorrow, how many places must change?"
*Fix:* one `switch`/`Map` returning a fully configured builder.

### S3. Inconsistent sibling contracts
`setA` silently ignores `null`/`""`; `setB` NPEs. *Ask of every public method:* what does it do with
`null`, empty, oversized input? Are the answers the same, on purpose? *Fix:* one contract for the
whole surface.

### S4. Fragile cleverness
A guard whose correctness depends on an unwritten invariant (`startsWith` on the right type, the
right call order, existence before `toRealPath`). *Fix:* make the invariant a comment **and** a test,
or replace it with the boring version.

### S5. Leaky abstraction in a public API
A name promising one thing, delivering another (`getFirstChild()` returning a whitespace text node).
*Fix:* rename or filter; document the surprising case with its exact shape.

### S6. Silent failure
An error path swallowing what the operator needs, or exposing what they should not see.
*Ask:* "at 03:00 in production, what does the operator see?" *Fix:* domain exception naming the
input, cause preserved in the log, nothing internal in the response.

### S7. Eager work at startup
`@PostConstruct` unpacking a virtual filesystem, reading 80 KB of JS, warming a cache — on every pod
start, for a feature used by 3 of 50 scripts. *Fix:* lazy memoised init (`computeIfAbsent`,
holder idiom), and measure.

### S8. Repeated construction in a hot path
A `Transformer`/`TransformerFactory`/`Pattern`/`Format` per call. *Ask:* how many times per request?
*Fix:* build once — unless it is deliberately per-call for thread safety, in which case **say so**,
or the next reader "optimises" it back.

### S9. Subject-grown constructor
Eight parameters, six collaborators, three rarely used, mirrored in a second file by hand.
*Fix:* group what always travels together into a named collaborator; split the class; delete the
duplicate wiring.

### S10. Copy-paste with a twist
Near-identical blocks where one copy was edited (`removeIf` + `add` in five methods; two `resolve()`
implementations, one with the containment check). *Fix:* extract a named method — the name states the
semantics five call sites only imply.

### S11. Unrelated change bundled in
A version bump, a formatting sweep, a fix for another ticket. *Fix:* its own commit/MR, or at minimum
a line in the description.

### S12. Configuration duplicated across files
The same literal in `pom.xml` and a Java constant; the same resource path in the build plugin and the
class. *Fix:* one source of truth, or a comment pointing at the other.

### S13. Tests that cannot fail
Each language tested in its own run; `doAnswer` without `verify`; a mock replacing the code under
review; "assert no exception". *Ask:* what production change turns this red? If "none", it is
decoration. *Fix:* a test that exercises the **boundary** — both languages in one JVM, the forged input
rejected rather than handled, the mock verified.

### S14. Documentation that cannot be typed
`port.getChild("description")..getTextContent()`; an example assuming non-null where the prose above
says null is possible; a named method that is not exported. *Fix:* run the snippet, fix it, add the
negative case.

### S15. Doc claims vs implemented facts
A doc section promising "Malformed XML and DOCTYPE declarations are rejected. External XML resources
are not loaded." while the parser also needs XInclude/XSD controls to make that sentence true.
*Fix:* align the claim with the implementation, or the implementation with the claim — and say which
in the report.

### S16. Security posture described in two places
The same boundary documented in a factory **and** re-decided by the caller. Belt and braces only work
when they agree; when they disagree, the looser one wins and nobody notices.

---

# Part III — Triage table

| Symptom in the diff | First thing to check |
|---|---|
| `Context.newBuilder()` / `ScriptEngine` / plugin loader | §1.1 — enumerate and diff all construction sites |
| `allowAccessInheritance` | §1.3 — reflection bridge |
| Two language runtimes on one classpath | §1.4 — shared-engine policy conflict |
| `path.resolve(userValue)` | §2 — guard on resolved path **and** on the base components |
| `toRealPath()` in a guard | §C.2 — does the error path skip the guard? |
| `DocumentBuilderFactory.newInstance()` | §3 — secure-processing + disallow-doctype + ACCESS_EXTERNAL_* |
| `XPath.evaluate` with a guest string | §1.6 — complexity/backtracking limit |
| `@PostConstruct` doing IO | S7 — eager startup, lazy alternative |
| `new TransformerFactory` inside a method | S8 — per-call construction in a hot path |
| Minified blob added | §7 — integrity manifest, then read the manifest |
| `PIP_TRUSTED_HOST`, `curl -k`, `fail=false` | §6/§7 — TLS / gate never fails |
| `*-SNAPSHOT` version bump in a feature MR | S11 — unrelated bundled change |
| `e.getMessage()` in a response body | §6 — internal leak |
| Two sibling setters / appenders | S3 — inconsistent null/empty contract |
| "refactoring per review comments" with no comments | Phase 0 — was there actually a review? |
| A doc section listing protections | §E — does the list match the code? |
| A parser fed by *guest* code | §1.6 — untrusted data × trusted script = DoS |
