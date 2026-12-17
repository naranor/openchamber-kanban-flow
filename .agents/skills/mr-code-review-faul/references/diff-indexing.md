# Diff indexing — how to read a big MR without missing the finding

Reading a diff top-to-bottom is how reviewers spend forty minutes on the first file and skim the
other forty-nine. Index first: compute **what exists**, **how big it is**, **what order to read it
in**, and **which lines to grind through a regex reducer**. Then read, knowing nothing is unseen.

This is a shell-first phase. Every command below is copy-pasteable on Windows PowerShell against a
fetched MR branch.

---

## 0. Fetch the branch

```powershell
cd .tmp
git clone --filter=blob:none --no-checkout https://git.<host>/<group>/<project>.git <slug>
cd <slug>
git fetch origin "refs/merge-requests/<iid>/head:mr<iid>"
$base = git merge-base mr<iid> origin/master
```

`--filter=blob:none` keeps the clone small; blobs arrive on demand when checked out.

**PowerShell gotcha:** git writes progress to stderr, which PowerShell surfaces as
`NativeCommandError` with `Exit code: 1` **even on success**. Do not conclude failure — verify:

```powershell
Test-Path .git; git log --oneline -1 mr<iid>
```

---

## 1. Size map — where the risk lives by volume

```powershell
git diff --stat "$base...mr<iid>"
git log --format='%h %an %ad %s' --date=short "$base..mr<iid>"
```

Read the stat output for three signals:

- **Docs and vendored blobs dominate the line count.** A 3 000-line diff where 2 800 lines are
  `licenses/*/LICENSE` and `.adoc` has maybe 400 real lines. Say so in the report; it changes the
  reviewer's own expectation of effort.
- **A file nobody would expect.** A `pom.xml` version bump, a `build.sh` env export, a `*.json`
  manifest inside a feature MR.
- **Test volume vs production volume.** A feature with 300 lines of tests for 80 lines of code is
  often a well-made MR; the inverse is a warning.

Commit messages are evidence about *how* the branch was built:

- `refactoring per review comments` with **no** review comments in `gitlab-mr-notes-list` → history
  reconstructed or feedback verbal. Note it, do not accuse.
- A single `squash`-feeling commit for a 3 000-line change → the story is in the diff only.
- Commits alternating between two tickets → bundled scope.

---

## 2. Surface — what is reachable at runtime at all

```powershell
git diff "$base...mr<iid>" -- 'src/main/**' ':!**/*.min.js' | Measure-Object -Line
git diff --numstat "$base...mr<iid>"
```

`--numstat` gives `added<TAB>deleted<TAB>path`. Turn it into a sortable list so the biggest logic
file is not the one you find last:

```powershell
git diff --numstat "$base...mr<iid>" |
  ForEach-Object { $p = $_ -split "`t"; [pscustomobject]@{ Adds=[int]$p[0]; Dels=[int]$p[1]; Path=$p[2] } } |
  Sort-Object Adds -Descending | Format-Table -AutoSize | Out-String -Width 200
```

Then filter to code:

```powershell
... | Where-Object { $_.Path -match '\.(java|kt|go|py|ts|js|cjs)$' -and $_.Path -notmatch '\.min\.' }
```

---

## 3. Reducer commands — every regex hit is a hypothesis

Run reducers over the **whole repository**, not the diff. The most common security bug is a guard
that exists in the new code and is missing, or overridden, in code the diff never touched.

### Java / Kotlin — security and lifecycle surface

```powershell
$pats = @(
  'allowAllAccess','allowIO','allowHostAccess','allowNativeAccess','allowCreateThread',
  'allowEnvironmentAccess','allowExperimentalOptions','allowPolyglotAccess','allowHostClassLookup',
  'allowAccessInheritance','newBuilder\(','HostAccess\.',
  'FileSystem\.','Paths?\.of\(','\.resolve\(','toRealPath','normalize\(','startsWith',
  'setFeature','ACCESS_EXTERNAL','disallow-doctype','FEATURE_SECURE_PROCESSING',
  'DocumentBuilderFactory','TransformerFactory','XPathFactory','SAXParser','XMLInputFactory',
  'ObjectInputStream','enableDefaultTyping','readObject','Class\.forName','setAccessible',
  'Pattern\.compile','Runtime\.getRuntime','ProcessBuilder','exec\(',
  'getBytes\(\)','getMessage\(\)','printStackTrace','log\.(debug|info|warn|error)\(.*(token|secret|password|key)'
)
Get-ChildItem -Recurse src/main -Include *.java,*.kt |
  Select-String -Pattern $pats |
  ForEach-Object { $_.Path.Replace("$PWD\","") + ":" + $_.LineNumber + "  " + $_.Line.Trim() }
```

Reduce the output by hand into: *new findings*, *pre-existing facts I must account for*,
*irrelevant matches*. The middle bucket is the valuable one — it is where "the guard was added here
and not there" appears.

### Java — lifecycle and shared state

```powershell
Get-ChildItem -Recurse src/main -Include *.java |
  Select-String -Pattern '@PostConstruct','@PreDestroy','static\s+\w+\s+\w+\s*=','private\s+(?!final).*\s+(Map|List|Set)<','synchronized','volatile','ThreadPool','ExecutorService','createTempDirectory' |
  ForEach-Object { $_.Path.Replace("$PWD\","") + ":" + $_.LineNumber + "  " + $_.Line.Trim() }
```

This finds: eager initialisation, mutable fields on singletons, temp directories whose cleanup lives
only in `@PreDestroy`, and unsafely published state.

### JavaScript / Python — what the guest can reach

```powershell
Get-ChildItem -Recurse src/main -Include *.js,*.cjs,*.py |
  Select-String -Pattern 'require\(','child_process','process\.','fetch\(','XMLHttpRequest','eval\(','new Function','__proto__','os\.system','subprocess','exec\(','import os','socket' |
  ForEach-Object { $_.Path.Replace("$PWD\","") + ":" + $_.LineNumber }
```

For a **minified** bundle this is noisy; do it anyway because the **counts** by pattern are a cheap
triage, then read the surrounding context of the interesting ones (see the scanner false-positive
note in `findings-taxonomy.md`).

### Build and CI

```powershell
Select-String -Path pom.xml,build.sh,.gitlab-ci.yml,Dockerfile -Pattern `
  'SNAPSHOT','fail\.false','MAX_\w+_ISSUES','TRUSTED_HOST','NODE_TLS','curl -k','--insecure','PIP_','npm config','latest','<version>' -ErrorAction SilentlyContinue |
  ForEach-Object { $_.Filename + ":" + $_.LineNumber + "  " + $_.Line.Trim() }
```

---

## 4. Compute the read order

Read in **dependency order**, not alphabetically or by diff position:

1. **Value objects / DTOs / records** — the contracts everything else depends on.
2. **Factories and configuration** — where policy is decided.
3. **New services / the main new class** — the behaviour under review.
4. **Callers of anything changed** — `git grep` for each changed public method name.
5. **Tests.**
6. **Docs.**
7. **Build files and vendored blobs last** — they are what people skim, so read them deliberately.

To find callers of everything changed:

```powershell
git diff --name-only "$base...mr<iid>" -- 'src/main/**' | ForEach-Object {
  $f = [IO.Path]::GetFileNameWithoutExtension($_)
  git grep -n -- "new $f(" "src/"
}
```

---

## 5. Working lists while reading

Keep them in a scratch file as you go, not in your head. Three columns become the report.

```
ATTACK SURFACE
  - new input: 	 utils.parseXml(xml)                -> guest-controlled XML
  - new sink:   	 NodeInventoryClient.saveDataset    -> unvalidated bytes leave the process
  - new dep:    	 fast-xml-parser 5.11.2 (vendored)  -> supply chain
  - new FS/Net: 	 readParsingTemplate                -> filesystem read from guest

TRUST BOUNDARY
  - weakens: allowAccessInheritance(true) on the shared context
  - holds:   disallow-doctype-decl + ACCESS_EXTERNAL_* = "" on parser

CONTRACT
  - setCurrentJson silently ignores ""      vs
  - appendDatasetJson NPEs on null          -> inconsistent siblings
```

Every entry that survives Phase 3 becomes a finding. Everything else either becomes a remark or
disappears — and disappearing is a valid outcome that should not be mourned.
