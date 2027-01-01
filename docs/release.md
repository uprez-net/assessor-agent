# Release pipeline

Task P7-T1. The pipeline builds every target twice from clean runners, proves the two builds are
byte for byte identical, writes a CycloneDX SBOM, a licence report and `SHA256SUMS`, signs what
the owner has given it keys for, and leaves a **draft release as a workflow artefact**. On a tag
run it then attaches the bundle to the tag's GitHub release. When it finishes, the website is built
again so its download buttons point at the new files ([The website](website.md)).

Releases are driven by a changelog file (see [Cutting a release](#cutting-a-release)): every pull
request from `staging` into `main` adds `changelog/v<version>.md`, whose `bump` decides the
version, and merging it tags the merge commit, creates the GitHub release from that file and
starts the build. Nobody pushes a tag by hand.

- Workflows: [`.github/workflows/release.yml`](../.github/workflows/release.yml), which calls
  [`.github/workflows/release-sign.yml`](../.github/workflows/release-sign.yml) for the macOS and
  Windows signing jobs; [`.github/workflows/release-publish.yml`](../.github/workflows/release-publish.yml),
  which tags and releases after a release pull request merges; the changelog check in
  [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)'s static checks job
- Changelog files: [`changelog/`](../changelog/README.md)
- Tool: [`tools/release`](../tools/release) (`bun run release <command>`)

## When it runs

| Trigger | What happens |
|---|---|
| A release pull request merges into `main` | Publish release tags the merge commit `v<version>`, creates the GitHub release with the changelog file's notes, and starts Release on the tag (a tag made with `GITHUB_TOKEN` starts no push run, so it starts a manual run on the tag). That run is a tag run, as below, and ends by attaching the bundle to the release. |
| Push of a tag `v*` (for example `v0.1.0`), or a manual run on such a tag | The only runs that sign. The tag must equal `v` + the version in `apps/cli/package.json`, and the tagged commit must be reachable from `main`, or the run fails before anything is signed. The signing jobs then wait for a reviewer of the `release` environment. |
| Manual run on a branch (Actions, Release, Run workflow) | Unsigned dry run: build twice, compare, hardened-runtime check, unsigned draft artefact (the offline bundle) and its offline install check on six platforms. |
| Nightly (02:23 UTC, on `main`) | Unsigned: build twice, compare and run the hardened-runtime check, so a product change that breaks reproducibility shows up the next day, not at tag time. Skipped when the same commit passed a nightly in the last 7 days ([When CI runs](ci.md)). No draft artefact. |
| Pull request into `main` (a release always changes `bun.lock`) | Unsigned dry run, as for a manual run, unless the same tree already passed one ([A release is rehearsed once](ci.md#a-release-is-rehearsed-once)). |
| Pull request into `staging` that changes `tools/release`, `tools/build` or a release workflow | The same dry run. A pull request that changes only `bun.lock` stops after the scope job. |

What stops an unreviewed commit from being signed:

- **The tag ruleset** (Owner setup, step 2) limits who can create a `v*` tag at all.
- **The `release` environment** (step 3) holds every signing secret, admits only `v*` tags, and
  makes a second person approve each signing job. That reviewer checks that the run's commit is
  on `main` (Cutting a release, step 3). These two are the gates.
- **The workflow** signs only on a `v*` tag (`SIGNING_EVENT`), and the signing jobs repeat that
  test.
- **The `verify` job's main check** fails when the tagged commit is not reachable from `main`.
  This is defence in depth, not a gate: it runs from the tagged commit's own workflow, so a tag
  on an unreviewed commit could carry a workflow without it, and "on `main`" only means
  "reviewed" while the `main` ruleset (step 1) blocks direct and force pushes.

## Jobs

1. **verify**: `bun run verify`, unless CI already passed on the same tree (a notice says so; a
   pull request's own CI run covers it, and a re-run always repeats it), then the tag and version
   check, then (on a tag) the check that the tagged commit is reachable from `main` (defence in
   depth, see above). It shows as "verify the release", so it is never taken for CI's required
   `verify` check.
2. **build (a) and build (b)**: two clean builds on separate fresh `blacksmith-4vcpu-ubuntu-2404` runners, with no
   cache (`setup-bun` runs with `no-cache: true` in every release job, so not even the Bun
   executable comes from the Actions cache). Each sets `SOURCE_DATE_EPOCH` to the commit time, runs the BUILD-SPEC build (`tools/build`'s
   `Bun.build` options, in a child process with that environment) for all eight targets
   (`bun run release build`), writes `sbom.cdx.json`, `LICENCES.md` and
   `SHA256SUMS`. The build environment also fixes `TZ=UTC` and `LC_ALL=C`; every list the tool
   writes is sorted by code unit, never by locale.
3. **reproducible**: checks every file against its `SHA256SUMS`, then fails unless the two
   `SHA256SUMS` list the same files with the same SHA-256 (`bun run release compare`). This is the
   P7-T1 acceptance criterion "two clean builds produce identical hashes".
4. **hardened-runtime** (`blacksmith-6vcpu-macos-26` for arm64, `macos-15-intel` for x64; every run, no secrets):
   signs each darwin binary ad hoc with the hardened runtime and
   `tools/release/macos/entitlements.plist`, then runs `aa --version` and `aa doctor --offline`.
   It fails unless the JIT is on (a DFG-compile probe). A notice records how the binary behaves
   with no entitlements at all. macOS does not withhold the JIT from an ad-hoc signature, so the
   real entitlement check is **signed-macos** on a tag run (see Decisions). The draft does not
   wait for it (Intel Mac runners can be slow to start), but draft-installers does, so nothing is
   signed with minisign or attached unless it passed.
5. **sign-macos** (`blacksmith-6vcpu-macos-26`, tag only, `release` environment, in `release-sign.yml`):
   codesigns both darwin binaries with the hardened runtime and the entitlements file, then
   notarises them. Each part runs only when its secrets exist, and otherwise prints a notice and
   passes the binaries on unsigned. **signed-macos** (no secrets) then checks each binary on its
   own architecture: `codesign -dvv` must show `Authority=Developer ID Application` and the
   `runtime` flag, then `aa --version`, `aa doctor --offline` and the JIT probe must pass. It runs
   only when sign-macos signed with the certificate, so Bun's own ad-hoc signature, which does
   not apply the JIT restriction, can never pass as the proof.
6. **sign-windows** (in `release-sign.yml`) (`windows-2025`, tag only, `release` environment): Authenticode-signs both
   Windows binaries with an RFC 3161 time stamp, when its secrets exist; otherwise a notice.
7. **draft** (no secrets): assembles the release folder, keeps the unsigned build's checksums as
   `SHA256SUMS.reproducible`, adds the offline bundle's guides (`bun run release bundle`, which
   fails unless every target's binary, the SBOM and the licence report are there), writes the
   final `SHA256SUMS`, and uploads everything as the artefact `assessor-agent-<version>-draft`
   (kept 30 days). The draft is the offline bundle (P7-T2). Outside a tag run the macOS and
   Windows binaries in it are unsigned; the darwin-x64 one still carries Bun's own signature,
   which no longer matches, so re-sign it ad hoc (`codesign --force --sign -`) before it uses
   the keychain (#77 item 4).
8. **bundle-check** (every run that makes a draft, no secrets, six native runners and the two
   musl builds): follows the bundle's `INSTALL.md` on each platform. It checks that platform's
   files against `SHA256SUMS` with the platform's own tools (`sha256sum`, `shasum`, PowerShell
   `Get-FileHash`), then runs `aa --version` and `aa doctor --offline` with networking blocked
   (`sudo unshare --net` on Linux, a `pf` rule on macOS that drops all traffic from the user
   running `aa`, an outbound firewall rule for the binary on Windows, an `alpine:3` container with
   `--network none` for musl). It reads `aa doctor --offline --json` with `jq`: the `bundle`,
   `sandbox` and `ocr` checks must be `ok` (`bundle` and `ocr` for musl). On macOS a last step
   flushes the `pf` anchor and releases pf, so a reused runner is left as it was (#113). This is
   the P7-T2 acceptance criterion "installs and verifies on all six platforms with networking
   off".
9. **installers** (every run that makes a draft, no secrets; decision 0009): builds every
   installer from the draft's binaries with `bun run release installer`, on `blacksmith-4vcpu-ubuntu-2404` (the
   `.deb`, `.rpm`, `.apk` and `install.sh` of the four Linux targets, with nfpm), `blacksmith-6vcpu-macos-26` (both
   `.pkg`, with `pkgbuild` and `productbuild`) and `blacksmith-4vcpu-windows-2025` (both `.msi`, with WiX). Each
   runner first builds the optional desktop app (Phase 14) with the pinned Rust toolchain and
   `cargo build --locked` for Linux x64, both macOS targets and Windows x64, and stages it with
   `bun run release desktop`; the `.msi` and `.pkg` offer it as an unselected feature or choice,
   `install.sh` as `--desktop`, and Debian and Fedora get a separate
   `assessor-agent-desktop-<version>-linux-x64.deb` and `.rpm`. nfpm
   and WiX are downloaded at the versions pinned in the workflow's `env` and checked by SHA-256
   before use, like minisign. **The installers are not signed** (no certificates yet); on a tag
   run a notice says so.
10. **installer-check** (eight native runners, no secrets): installs each installer silently with
   networking blocked, the same way as bundle-check (`unshare --net`, `pf`, a firewall rule,
   `--network none` containers: fedora for the `.rpm`, `alpine:3` for the `.apk` and the musl
   `install.sh`). It runs `aa --version`, `aa doctor --offline --json` (`bundle`, `sandbox` and
   `ocr` ok; `sandbox` is not asked in containers) and `aa setup --non-interactive`
   (`tools/release/ci/aa-checks.sh`), runs the JIT probe on macOS, installs again over itself,
   uninstalls, and checks that the binary, the link or `PATH` entry, the shortcut and the package
   receipt are gone while a file in the data root is still there.
11. **draft-installers** (after hardened-runtime, bundle-check and installer-check): adds the installers to the
   draft and writes `SHA256SUMS` again over everything.
12. **sign-sums** (tag only, `release` environment, after draft-installers): downloads minisign 2.0.1
   (pinned by SHA-256), signs `SHA256SUMS` and replaces the draft artefact with the signed one. No checkout and no Bun run
   in this job; only the signing step sees the key, which is removed by a trap set before it is
   written.

### Contents of the draft artefact

| File | What it is |
|---|---|
| `bun-<target>/aa` or `aa.exe`, `aa.map` | The binary and its linked source map, for each of the eight targets |
| `sbom.cdx.json` | CycloneDX 1.6 SBOM: the embedded Bun runtime (`required`, version from `.bun-version`), and every package in `bun.lock`, `scope: required` for the run-time closure of the shipped workspaces, `excluded` for build and test tooling; licence and SHA-512 from the lockfile; a `dependencies` graph from the product to the runtime and its direct packages and from each package to what it requires |
| `INSTALL.md` | The offline install guide ([`docs/offline-install.md`](offline-install.md)): checking the bundle, installing on each platform, verifying with `aa doctor --offline` |
| `MODEL-SETUP.md` | The model server guide ([`docs/model-setup.md`](model-setup.md)): llama.cpp `llama-server` (default) and Ollama, set up offline |
| `PROVIDERS.md` | The provider guide ([`docs/providers.md`](providers.md)): connecting `aa` to a model server, refusals, hosted providers (#128) |
| `LICENCES.md` | Licence report: the runtime, totals and every package, with the verdict of the licence gate of `tools/checks` (a package that is missing but not platform-specific fails, as in the gate); then the embedded data, the licence texts shipped and each shipped package's notice files |
| `LICENCE-Apache-2.0.txt` | Full text of each licence in `LICENCE_TEXTS` that the embedded data is under (the OCR pack's `eng` data is Apache-2.0, though its npm package declares MIT) or that a shipped package names (tesseract.js, tesseract.js-core, msgreader, openai and others are Apache-2.0); listed in `LICENCES.md` under Licence texts |
| `third-party/<name>@<version>/` | Each shipped package's own `LICENSE`, `LICENCE`, `COPYING` and `NOTICE` files, copied unchanged, so their copyright lines ship; `LICENCES.md` names the packages that carry none |
| `INSTALLERS.md` | The download-and-run guide for the installers ([`docs/install.md`](install.md)) |
| `assessor-agent-<version>-<platform>.msi`, `.pkg`, `.deb`, `.rpm`, `.apk`, `-install.sh` | The installers (decision 0009), unsigned for now; each holds its target's binary and the shared files, with the draft's earlier `SHA256SUMS` |
| `assessor-agent-desktop-<version>-linux-x64.deb`, `.rpm` | The optional desktop app for Debian and Fedora (Phase 14), which depends on the same version's CLI package and WebKitGTK 4.1; on the other platforms the app is inside the installer |
| `SHA256SUMS.reproducible` | Checksums of the unsigned, reproducible build |
| `SHA256SUMS` | Checksums of every file in the draft, signed binaries included |
| `SHA256SUMS.minisig` | minisign signature of `SHA256SUMS` (only when the key is set) |

GitHub artefacts do not keep the executable bit: run `chmod +x` on the Linux and macOS binaries
after download.

## Decisions

- **Installers, unsigned for now** ([decision 0009](decisions/0009-installers.md)). Every target
  gets a native installer next to its archive. There are no Authenticode or Developer ID Installer
  certificates yet, so the `.msi` and `.pkg` are not signed and not notarised; `docs/install.md`
  tells users to check each file against `SHA256SUMS` (signed with minisign) instead. Signing them
  is a follow-up once the certificates are in the `release` environment.

- **SBOM from `bun.lock`, not syft.** The BUILD-SPEC names syft. The SBOM is instead generated by
  `tools/release` from `bun.lock` and the installed package manifests, with the same parser and
  licence data as the repo's licence gate. Proposed in
  [decision 0003](decisions/0003-sbom-from-lockfile.md), which needs the owner's sign-off.
- **The Bun runtime is in the SBOM by hand.** `bun build --compile` embeds the runtime of the Bun
  that builds, which is not in `bun.lock`. `bun run release sbom` and `licences` fail unless the
  running Bun is the version in `.bun-version`, so the component names what CI ships. Bun is MIT
  licensed but statically links JavaScriptCore and WebKit, which are LGPL-2 (Bun's licence page);
  the SBOM and licence report say so. Whether that needs a notice or relinking offer in the
  release is an owner decision.
- **macOS entitlements: `allow-jit` only.** The BUILD-SPEC requires the JIT entitlement. Bun's
  codesign guide (bun-types docs, `guides/runtime/codesign-macos-executable`) lists four more as
  "optional, but recommended", with no reason: `allow-unsigned-executable-memory`,
  `disable-executable-page-protection` (the broadest exemption, which also covers the previous
  one), `allow-dyld-environment-variables` and `disable-library-validation`. Each weakens the
  hardened runtime, and the guide's own `codesign` command does not turn the hardened runtime on,
  so the list says nothing about what a hardened binary needs. Only `allow-jit` is granted.
  - Evidence so far (PR #97 CI, both architectures): signed ad hoc with the hardened runtime and
    this file, `aa --version`, `aa doctor --offline` and the JIT probe pass (`DFG compiles: 1`).
    Signed ad hoc with the hardened runtime and **no** entitlements, they also run with the JIT
    on, so macOS does not apply the JIT restriction to an ad-hoc signature, and the ad-hoc job
    cannot show that `allow-jit` is enough.
  - The proof is the **signed-macos** job of the first tag run: it runs the JIT probe on the
    Developer-ID-signed arm64 and x64 binaries before anything is published. If it fails, add
    `allow-unsigned-executable-memory` first, then `disable-executable-page-protection` only if
    still needed, and record the failing run here.
  - The JIT probe ([`tools/release/macos/jit-probe.cjs`](../tools/release/macos/jit-probe.cjs)) runs through the binary's embedded Bun
    (`BUN_BE_BUN=1`) and fails unless JavaScriptCore's DFG JIT compiles a hot function; without
    JIT memory JavaScriptCore silently falls back to its interpreter, so "it runs" is not enough.

## Owner setup

Never commit a key or certificate.

Do steps 1 to 3 **before the first `v*` tag is pushed**.

1. **`main` ruleset.** Settings, Rules, Rulesets, New branch ruleset: target the default branch
   (`main`), enforcement Active, rules "Restrict deletions", "Block force pushes", "Require a
   pull request before merging" with at least one required approval ("Dismiss stale pull request
   approvals when new commits are pushed" and "Require approval of the most recent reviewable
   push" ticked), and "Require status checks to pass" with the CI checks. Leave the bypass list
   empty. Without it, "the tagged commit is on `main`" says nothing about review.
2. **Tag ruleset.** New tag ruleset: target tags matching `v*`, enforcement Active, rules
   "Restrict creations", "Restrict updates" and "Restrict deletions". On a repository owned by a
   user account, not an organisation, the bypass list takes roles, GitHub Apps and deploy keys,
   not individual people: add the **Repository admin** role and the **GitHub Actions** app (Publish
   release creates the tag after a release pull request merges into `main`), and give admin
   permission only to the people who may cut a release. Agents and other contributors then cannot
   push a `v*` tag. Without the GitHub Actions app in the bypass list, Publish release fails at
   the tag and the owner tags the merge commit by hand.
3. **`release` environment.** Settings, Environments, New environment `release`. Create it before
   the first tag: when a run names an environment that does not exist, GitHub creates it with no
   protection rules, and those jobs run with no reviewer.
   - Deployment branches and tags: "Selected branches and tags", add only the tag rule `v*`.
   - Required reviewers: at least one person who did not write the release (the BUILD-SPEC's two
     humans for release scripts); tick "Prevent self-review".
   - Untick "Allow administrators to bypass configured protection rules". Otherwise the owner, as
     an admin, can approve their own deployment and skip the second person.
   - Put **every signing secret below in this environment's secrets**, not in repository
     secrets, and the variables in its variables. A job without `environment: release` (every
     job a pull request or branch can run) then cannot read them. Delete any copy of them from
     the repository secrets: a job in the environment also sees repository secrets, and every
     other job would too.
4. Add the secrets below to the environment. Each signing step is skipped, with a notice in the
   run, until its secrets exist, so they can be added one at a time.

On a tag run the reviewer gets two approval prompts: `sign-macos` and `sign-windows` together,
then `sign-sums` after `draft`. Approve only after the checks in Cutting a release, step 3.

### minisign (signature over `SHA256SUMS`)

1. On a trusted machine, with minisign 2.0 or later: `minisign -G` (choose a password) makes a
   post-quantum SLH-DSA pair, `~/.minisign/minisign2.key` and `minisign2.pub`; add `-W` for a key
   without a password. An Ed25519 pair from `minisign -G -E` (or from minisign 0.12) works too.
2. Secret `MINISIGN_SECRET_KEY`: the whole content of the secret key file (`minisign2.key` or
   `minisign.key`).
3. Secret `MINISIGN_PASSWORD`: its password (leave unset for a `-W` key).
4. Environment variable (not secret) `MINISIGN_PUBLIC_KEY`: the public key line from the `.pub` file
   (the second line, starting `U0` for SLH-DSA or `RW` for Ed25519). The workflow verifies the new signature with it. A secret of the same name
   is read too, but the public key is not secret, so a variable is the right place.
5. Publish the public key in `SECURITY.md` and `docs/install.md`, and build it into `aa`
   (`apps/cli/src/update/release-key.ts`; a test compares it with `SECURITY.md`), in one pull
   request. Keep the secret key file offline. An SLH-DSA signature needs minisign 2.0 or later to
   verify; say so beside the key.

`aa update` (decision 0014) installs a release only if it is signed with the key built into the
version doing the update, and offers it only once `SHA256SUMS`, `SHA256SUMS.minisig` and the
installers are attached. It reads SLH-DSA signatures only, so do not go back to an Ed25519 key.

**Changing the key.** Release a version that has the new public key built in but is still signed with
the old key, then sign every later release with the new one. Anyone who skips that version has to
update by hand once: their `aa` refuses the new key. If the old key leaked, change it at once and
say in the release notes that this update must be installed by hand.

The workflow passes the password on standard input. Before minisign runs, the sign step checks
the secret's shape and fails with what to change, never printing any of it: a first line other
than `untrusted comment: ...`, a key line that is not base64, a public key saved in place of the
secret key, a key that is neither an SLH-DSA nor an Ed25519 minisign secret key (minisign's own
message for this is `Unsupported signature algorithm`, as in the first signed run of v0.1.2), or a password-protected
key with no `MINISIGN_PASSWORD`. The signature is always named `SHA256SUMS.minisig` (`-x`), though
minisign 2.0 would name an SLH-DSA one `SHA256SUMS.minisig2`. Windows line ends, and a secret holding only the key line, are
accepted. After fixing the secret, rerun the release with **Run workflow** on the tag.

### macOS code signing and notarisation

Needs an Apple Developer Program membership.

| Name | Kind | Value |
|---|---|---|
| `MACOS_CERTIFICATE_P12` | secret | Base64 of the "Developer ID Application" certificate and private key exported as `.p12` (`base64 -i cert.p12`) |
| `MACOS_CERTIFICATE_PASSWORD` | secret | The `.p12` export password |
| `MACOS_SIGNING_IDENTITY` | secret | The identity name, for example `Developer ID Application: Example Pty Ltd (TEAMID1234)` |
| `APPLE_ID` | secret | Apple ID email used for notarisation |
| `APPLE_TEAM_ID` | secret | The ten-character team id |
| `APPLE_APP_PASSWORD` | secret | An app-specific password for that Apple ID (appleid.apple.com) |

Signing needs the first three; notarisation needs all six. A standalone binary cannot be stapled,
so macOS checks the notarisation ticket online the first time it runs; on a machine with no
network, users clear the quarantine attribute instead ([`docs/offline-install.md`](offline-install.md), macOS).

### Windows Authenticode

| Name | Kind | Value |
|---|---|---|
| `WINDOWS_CERTIFICATE_PFX` | secret | Base64 of the code-signing certificate and key as `.pfx` |
| `WINDOWS_CERTIFICATE_PASSWORD` | secret | The `.pfx` password |
| `AUTHENTICODE_TIMESTAMP_URL` | environment variable, optional | RFC 3161 time-stamp server; default `http://timestamp.digicert.com` |

Publicly trusted code-signing certificates issued since June 2023 keep the private key in
hardware (a token, HSM or cloud signing service) and cannot be exported as a `.pfx`. If yours is
one of those, the `signtool` step has to be replaced by the provider's signing action; open a task
for it rather than weakening the key storage.

### Installer signing (not set up yet)

The installers ship unsigned until the owner adds a certificate for each. What will be needed, in
the `release` environment:

- **Windows**: the Authenticode certificate above also signs the `.msi`.
- **macOS**: a **Developer ID Installer** certificate (a different certificate from the Developer
  ID Application one used for the binaries) as a base64 `.p12` with its password, for
  `productsign`; notarisation reuses `APPLE_ID`, `APPLE_TEAM_ID` and `APPLE_APP_PASSWORD`.

Until then nothing is to be set; the installers job builds and checks them unsigned.

## Cutting a release

The version lives in `apps/cli/package.json` (and the `apps/cli` entry of `bun.lock`), and
`main` only receives releases from `staging`. Each release pull request carries its own changelog
file, which decides the bump; [`changelog/README.md`](../changelog/README.md) says what each bump
means and how to write the notes.

1. On a branch from `staging`, write `changelog/next.md`: front matter `bump: major`, `minor` or
   `patch`, then the release notes. Run `bun run release prepare`: it sets the new version (the
   CLI's and the desktop app's, which must match; `release check-pr` and a test fail on drift)
   and renames the file `changelog/v<version>.md`. Merge that into `staging`.
2. Open the pull request from `staging` into `main`. The changelog step of CI's static checks job
   (part of the required verify check) fails unless the pull request adds exactly one changelog file, for its own
   version, whose bump takes `main`'s version to that version, and that version's tag does not
   exist. Put `Closes #<issue>` lines in its description for the issues the release finishes:
   GitHub closes them only on a merge into the default branch.
3. Merge it. **Publish release** tags the merge commit `v<version>`, creates the GitHub release
   with the file's notes, and starts **Release** on the tag. If it fails, fix the cause and run
   Publish release by hand on `main`: it publishes `main`'s version when its tag or release is
   missing, and refuses a tag that points at another commit.
4. The reviewer of the `release` deployments, before approving:
   - confirms that the run's commit is on `main`: open the commit from the run's summary page;
     GitHub lists the branches that contain it under the commit message, and `main` must be one
     (or `git merge-base --is-ancestor <sha> origin/main` after a fetch). Do not rely on the
     `verify` job's own check for this;
   - checks that **verify**, **reproducible** and **hardened-runtime** passed;
   - after the run, reads the notices: any skipped signing step is listed there.
5. Check that **bundle-check** passed on all six platforms and both musl builds. The **assets** job then attaches one
   archive per target, `assessor-agent-<version>-<target>.tar.gz` (the target's folder beside
   `SHA256SUMS`, the guides, the SBOM and the licence files, executable bits set), plus
   `SHA256SUMS` and `SHA256SUMS.minisig`, to the release. Check them:
   `sha256sum --check SHA256SUMS` and, with the public key and minisign 2.0 or later,
   `minisign -Vm SHA256SUMS -x SHA256SUMS.minisig -P <public key>`.

Until the signing secrets exist the signing jobs pass the binaries on unsigned, with a notice,
and the release says nothing about it: add a line to the changelog file's notes when a release
ships unsigned binaries.

A tag pushed by hand (only people the tag ruleset allows can) still runs the whole pipeline; with
no release for the tag, the assets job creates a draft release to write notes for and publish.

## Running it locally

```sh
bun run release reproduce --target bun-linux-x64   # two clean builds, compared by SHA-256
bun run release reproduce --target bun-linux-x64 --target bun-darwin-arm64   # --target once per target
bun run release build --out dist/release            # all eight targets; --out may come before or after the targets
bun run release sbom --out dist/release
bun run release licences --out dist/release         # fails on a disallowed licence or a missing package
bun run release bundle --out dist/release           # adds the guides (INSTALL.md, MODEL-SETUP.md, ...); needs all eight targets
bun run release checksums --out dist/release
bun run release compare dist/a/SHA256SUMS dist/b/SHA256SUMS
bun run release version --tag v0.1.0
bun run release prepare                             # bump as changelog/next.md asks; rename it
bun run release check-pr --base origin/main         # the release pull request check
bun run release notes                               # the current version's release notes
```

Output folders must be under `dist/`. Without `SOURCE_DATE_EPOCH` the tool uses the commit time of
`HEAD`.

## Checking a release yourself

On a Linux x64 machine with the Bun version in `.bun-version`: check out the tag, run
`bun install --frozen-lockfile`, set `SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)`, then run
`build`, `sbom`, `licences` and `checksums` as above, and
`bun run release compare dist/release/SHA256SUMS <draft>/SHA256SUMS.reproducible`. Every file
should match. Linux binaries, the SBOM and the licence report also match the final `SHA256SUMS`;
the macOS and Windows binaries differ from it only by their signatures. (The licence report and
SBOM read installed package manifests, so they are compared on the same host platform as CI.)
