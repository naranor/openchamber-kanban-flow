# Security checklist for merge request reviews

Organised by category. Skim before every review; read the relevant section in depth while reviewing.

Each item has a **question to answer** and, where useful, the specific thing that usually goes wrong.

---

## 1. Sandboxes and untrusted execution

Applies to: plugin systems, scripting engines (GraalVM, Nashorn, JSR-223), expression languages, rule engines, template rendering, user-supplied lambdas.

The question is never "is there a sandbox?" It is **"what exactly does it cover, and can I construct an object that bypasses it?"**

### 1.1 Coverage across construction sites

- Enumerate **every** place a sandboxed runtime object is created (`Context.newBuilder(...)`, `ScriptEngine`, `ClassLoader`, `SecurityManager` replacement, custom `FileSystem`, `ProtectionDomain`).
- Diff their configuration **field by field**. A guard in `buildPythonContext()` and a bare `newBuilder()` in `buildJsContext()` is a bypass, not an optimisation.
- Check whether a *shared* object (engine, thread pool, cache, class loader) can be poisoned by the least-restricted construction site.

### 1.2 Shared-engine policy conflicts

Some runtimes require that per-context restrictions be **identical across all contexts of one engine**. If they are not, either the second context fails, or it silently inherits the weakest configuration. Both outcomes are bugs, and the second is a vulnerability.

Known instance: GraalVM polyglot — `allowCreateThread`, `allowNativeAccess`, `allowPolyglotAccess`, `allowIO` must match for all contexts of an engine.

When you see multiple language artifacts on one classpath (`js-community`, `python-community`, `wasm`), assume they share an implicit engine unless the code passes an explicit `.engine(...)`.

### 1.3 Host-access policy

- Is `HostAccess.ALL` / `allowAllAccess(true)` in use? Where?
- Does `allowAccessInheritance(true)` (or equivalent) *widen* what a restrictive policy like `EXPLICIT` was meant to restrict? This is a classic self-defeating combination.
- Does `allowHostClassLookup(...)` expose arbitrary classes by predicate?
- Are exported methods (`@HostAccess.Export`, `@Implementable`) reentrant and null-tolerant? Guest code calls them at will.

### 1.4 Filesystem and network

- Is `allowIO(IOAccess.NONE)` set where nothing is needed?
- If a custom `FileSystem` is installed: does the containment selector compare **paths component-wise**? Does it resolve symlinks? Is the decoration order (composite → allow-internal → read-only) applied the way the docs intend, and does the *guest* reach a wrapper that is less restrictive than intended?
- Practical test: `newReadOnlyFileSystem(newDefaultFileSystem())` read-only-ifies the **whole host**, not a directory. If you see `newDefaultFileSystem()` reachable from the guest, that is the finding.

### 1.5 Resource exhaustion

A sandbox that can be made to allocate without bound is a denial-of-service, not a boundary.

- Are there CPU, statement, heap, output-size or AST-depth limits?
- Does any exported parser accept unbounded input? XML/SVG/JSON "bombs", deeply nested structures, and quadratic regex are the usual suspects.
- Does guest code control the size of anything the host then serialises?

---

## 2. Path handling

- Where does each path component come from? **Trace it to the input** (HTTP param, queue message, file content, config).
- Is there a `..` rejection, a `normalize()`, a `toRealPath()`, and a `startsWith()`? Which of them are on each component?
- **Is the guard applied to the relative part only, or to the base directory's components too?** A guard that protects `file` but not `version` or `iteration` protects nothing.
- Is `startsWith` used on `Path` (safe) or on `String` (unsafe without a separator)?
- `toRealPath()` (resolves symlinks, requires existence) vs `normalize()` (lexical only, symlink-blind): the first is stronger, but changes the error for non-existent files.
- Zip/tar extraction: is there a `..` check on entry names? Is there a size limit per entry?
- Temp directories: is the predictable-name scenario relevant? Who can read/write it?

---

## 3. XML / YAML / deserialization

### XML

- `DocumentBuilderFactory`: `FEATURE_SECURE_PROCESSING`, `disallow-doctype-decl` (kills XXE *and* billion-laughs in one line), `ACCESS_EXTERNAL_DTD=""`, `ACCESS_EXTERNAL_SCHEMA=""`. Missing any of these on a parser that eats device/user XML is a finding.
- `TransformerFactory` used for serialising: `ACCESS_EXTERNAL_DTD=""` and `ACCESS_EXTERNAL_STYLESHEET=""`. Without them, a hostile stylesheet can read files.
- `SchemaFactory`, `Validator`, `SAXParser`, StAX `XMLInputFactory` (`SUPPORT_DTD false`, `IS_SUPPORTING_EXTERNAL_ENTITIES false`).
- XPath: `FEATURE_SECURE_PROCESSING`. XPath itself cannot read files, but unlimited expression complexity can burn CPU.
- **Check the exception path.** A parser that reports raw `SAXParseException` to a remote caller leaks absolute paths.

### Other deserialization

- `ObjectInputStream`, `readObject`, Kryo, Hessian, Jackson polymorphic typing (`enableDefaultTyping`, `@JsonTypeInfo` with `Id.CLASS`), SnakeYAML `Constructor`/`SafeConstructor`, `yaml.load` without `Loader=SafeLoader`.
- Is user-controlled JSON mapped onto a domain object whose setters have side effects?

---

## 4. Injection

- **Shell**: `Runtime.exec(String)`, `ProcessBuilder` with a single concatenated string, `bash -c`.
- **SQL**: string concatenation, `format`, `+`; ORM raw queries with interpolation.
- **Template**: user content rendered by a server-side template engine.
- **Log**: user content into logs with `\r\n` (log forging) or into `${jndi:...}` (Log4Shell surface).
- **Regex**: a **user-supplied pattern**, or user input interpolated into a pattern. Interpolation alone is usually ReDoS-only; a user-supplied *pattern* (`Pattern.compile(userInput)`) is a gadget.

---

## 5. Authentication and authorisation

- New endpoint? What secures it — the framework, the gateway, an annotation, or nothing?
- Does the change touch the access-control config, allowed scopes, or a bypass list?
- IDOR: does the handler fetch by an ID from the request without checking ownership/tenant?
- Is authorisation enforced **server-side** and on **every** route, not just the happy path?

---

## 6. Secrets, logging, and error surface

- New log statements: do they include tokens, passwords, connection strings, personal data, or full request bodies?
- Are exceptions returned verbatim to a caller (`e.getMessage()`, stack traces in a 500 body)? That leaks internals and sometimes credentials.
- Are new config keys defaulted to something insecure (`""`, `*`, `true`, `permitAll`)?
- Secrets in `build.sh`/CI: `PIP_TRUSTED_HOST`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, `curl -k`, `--insecure` — each disables TLS verification for a whole toolchain. The usual intent is "trust *this mirror*", the usual effect is "trust *anything*".

---

## 7. Supply chain

- New Maven/npm/PyPI dependency: is the coordinate plausible? Is the version pinned?
- Vendored blobs (minified JS, wheels, jars committed to the repo): do they carry an integrity manifest, and does the manifest **verify**?
- Does the build fetch from a public registry when an internal mirror exists?
- Did the pipeline's security scan actually run and actually block? Check the gate thresholds — `MAX_CRITICAL_ISSUES = -1` means "never fail".
- Licences: a new bundled library is a licence exposure as well as a security one.

See `integrity-verification.md` for the commands.

---

## 8. Concurrency

- Does the change introduce mutable state shared across threads? (`Map` fields, caches, `SimpleDateFormat`, `DocumentBuilderFactory`, non-thread-safe parsers as fields.)
- Lazy initialisation: is it safely published?
- New threads, executors, `CompletableFuture` without a bounded executor?
- `synchronized` around I/O or around guest code?

---

## 9. Crypto

- MD5/SHA-1 for anything but checksums, DES/RC4, ECB mode, hardcoded IV/salt, `Math.random` for tokens.
- Custom `equals` on a secret, timing-unsafe comparisons.
- Weakened TLS verification, as in §6.

---

## Reviewing a *security fix*

Security fixes deserve extra suspicion, because a partially fixed vulnerability is often worse than an unfixed one: it is assumed closed.

- What is the exact attack that was fixed? Write it down.
- Is there a regression test that **fails without the fix**? A test that passes both before and after proves nothing.
- Does the fix close the *class* of bug or one instance? If a second call site has the same shape, it is still vulnerable.
- Was the fix applied to every branch/backport?

---

## Quick triage table

| Symptom you see in the diff | First thing to check |
|---|---|
| `Context.newBuilder()` variants | §1.1 — compare all construction sites |
| `path.resolve(userValue)` | §2 — is the guard on the resolved result, and on the base too? |
| `DocumentBuilderFactory.newInstance()` | §3 — secure-processing + disallow-doctype |
| `Pattern.compile(inputFromRequest)` | §4 — ReDoS / gadget |
| Minified blob added | §7 — integrity manifest, then read the manifest |
| `e.getMessage()` in a response body | §6 — internal leak |
| `permitAll`, `new CorsConfiguration().applyPermitDefaultValues()` | §5 |
| A "refactoring per review comments" commit | Phase 0 — was there actually a review? |
