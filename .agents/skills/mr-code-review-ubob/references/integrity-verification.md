# Verifying integrity of newly vendored code

When a merge request adds a third-party library — a Maven/PyPI dependency, a vendored minified bundle, a downloaded wheel — "the lockfile says it is fine" is not a verification. These are the checks that turn it into one.

The goal is not to audit the entire library. It is to answer three questions cheaply:

1. **Is this the artifact the upstream project actually publishes?**
2. **Does the repository's own integrity manifest tell the truth?**
3. **Does the code do anything a parser has no business doing?**

---

## 1. Fetch the published artifact and hash it

Most ecosystems publish a content hash. Compare it to what is in the repository's manifest.

### npm

The npm registry returns the expected `integrity` for a version. Download the tarball and hash it:

```powershell
$dir = Join-Path $env:TEMP "verify"; New-Item -ItemType Directory -Force $dir | Out-Null
$pkg = Join-Path $dir "p.tgz"
Invoke-WebRequest -UseBasicParsing -Uri "https://registry.npmjs.org/<name>/-/<name>-<version>.tgz" -OutFile $pkg
(Get-FileHash -Algorithm SHA256 -Path $pkg).Hash.ToLower()
```

and compare with the manifest in the repo (often `BUNDLED-DEPENDENCIES.json`, `UPSTREAM.json`, or a `*.sha256` file). `tarballSha256` in a manifest that **matches** a freshly downloaded tarball is a good signal — it means whoever vendored it applied a reproducible process, not a `cp`.

You can also read the per-file hash. For a bundled file the manifest usually lists `filesSha256`:

```powershell
$umd = (Get-ChildItem -Recurse $dir -Filter "<file>").FullName
(Get-FileHash -Algorithm SHA256 -Path $umd).Hash.ToLower()
```

### PyPI

`https://pypi.org/pypi/<name>/<version>/json` lists `digests.sha256` for each distribution. Compare against what the build declares. For a `==`-pinned requirement installed by a build plugin, the pin itself plus a working hash manifest is usually enough.

### Maven

Compare the coordinate and version against the project's dependency management, and check the artifact with `mvn dependency:tree` (see below) so you know what actually resolved, not just what was declared.

---

## 2. Confirm what actually landed on the classpath

Declared dependencies and resolved dependencies are different things. Conflict resolution may pick an older version, or an exclusion may remove half of a language runtime.

```
mvn dependency:tree > /tmp/tree.log
```

Then grep for what matters:

- the new library, and its **transitive** baggage (a "zero-dependency" claim is worth checking);
- **language/runtime artifacts**: `js`, `python`, `wasm`, tooling like `profiler-tool` or `insight`. Two runtimes on one classpath is the precondition for the shared-engine policy conflict described in `security-checklist.md` §1.2;
- anything whose presence is unexplained by the MR description.

This step also catches the most boring failure: the dependency does not resolve at all on the target JDK.

---

## 3. Read the bundle for the things a parser should never do

For a minified/vendored JS blob, grep for the small set of patterns that indicate the library does more than parse:

```powershell
$c = [IO.File]::ReadAllText((Resolve-Path "<file>"))
foreach ($p in @('eval\(','new Function','require\(','process\.','child_process','XMLHttpRequest','fetch\(','__proto__','Function\(')) {
  "$p => " + ([regex]::Matches($c, $p)).Count
}
```

Interpretation matters more than the counts:

- `eval` / `new Function` in a data parser is a red flag, unless it is a template engine.
- `process.` / `child_process` / `require` mean it expects a Node host.
- `fetch` / `XMLHttpRequest` mean it can phone home.
- `__proto__` is **ambiguous** — see §4.

For Python, check `os.system`, `subprocess`, `exec`, `eval`, and network imports.

---

## 4. Do not report a defence as an attack

A library that hardens against injection necessarily contains the signatures of the injections it detects. A naive scan therefore screams at the most careful code in the bundle.

Real example: `fast-xml-parser` 5.11.2 contains the strings `nosql-proto-pollution`, `log-crlf-injection`, `log4shell-jndi`. These are pattern entries in the inlined `is-unsafe` sanitizer, which the parser applies to incoming XML *entities*. Nothing here is SQL.

How to tell a defence from a hole, quickly:

1. Find where the flagged string sits: in an **array of `{id, description, pattern}`** it is a detector; inside a `for` loop that assigns `obj[key]` it is a vulnerability.
2. Find the **call site**: a detector is invoked on user data (`onInputEntity`, `validate`, `sanitize`), a hole is invoked on the key the attacker controls.
3. Check what the code does with the match — block, rename, or ignore.

```powershell
$c = [IO.File]::ReadAllText((Resolve-Path "<file>"))
$i = $c.IndexOf("<flagged-string>"); $c.Substring([Math]::Max(0,$i-800), 1600)
```

For prototype pollution specifically: look for
`DANGEROUS_PROPERTY_NAMES`, `criticalProperties`, an `onDangerousProperty` callback, or a `__proto__` → `#__proto__` rename. If the library **renames or rejects** `__proto__`/`constructor`/`prototype` keys, that is the mitigation and you should say so.

---

## 5. Check against upstream, not just the tarball

A tarball hash proves "this is what npm serves". It does not prove "this is what the source repository contains", because a compromised maintainer publish is exactly the threat.

For a hash that looks surprising, compare against the upstream git tag:

```
https://api.github.com/repos/<owner>/<repo>/tags?per_page=5
https://raw.githubusercontent.com/<owner>/<repo>/<commit>/src/<file>.js
```

Read the two or three files that implement the security-relevant behaviour (options builder, sanitiser, the main parser loop). That is usually enough to confirm or refute the concern in minutes.

---

## 6. Record the conclusion in the report

State it plainly, and say what you compared:

> Vendored JS verified against the registry: `is-unsafe@2.0.0` sha256 `99f1556c…404bef23` matches the manifest; `txtfsm.umd.cjs` sha256 `a7e9bc9e…` matches `UPSTREAM.json`. No `eval`, `new Function`, `require` or network calls found.
>
> `fast-xml-parser` 5.11.2: prototype-pollution hardening confirmed against tag `80e88a8`. The `nosql-*` strings in the bundle are the inlined `is-unsafe` sanitiser, not SQL injection — expect SAST false positives here.

That paragraph saves the next reviewer three hours and stops the finding from being re-litigated.
