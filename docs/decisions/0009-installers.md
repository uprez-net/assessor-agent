# 0009: One-shot installers for every platform

- **Status:** accepted (product owner request, 19 December 2026); signing deferred, see below
- **Decided by:** Nabeel (product owner)
- **Tracking:** epic #213, issues #214 to #221 (milestone v0.2.1)

## Context

Until v0.2.0 a release attached one `.tar.gz` per target and the user followed `INSTALL.md` by hand. The product owner asked for a native installer on every platform that puts `aa` on the machine and on `PATH`, then opens a guided setup. There are no code-signing certificates yet (no Authenticode certificate, no Apple Developer ID Installer certificate), but the installers should still ship.

## Decision

### Formats

| Target | Installers |
|---|---|
| `bun-windows-x64`, `bun-windows-arm64` | `.msi` |
| `bun-darwin-arm64`, `bun-darwin-x64` | `.pkg` |
| `bun-linux-x64`, `bun-linux-arm64` (glibc) | `.deb`, `.rpm`, self-extracting `install.sh` |
| `bun-linux-x64-musl`, `bun-linux-arm64-musl` | `.apk`, self-extracting `install.sh` |

They are named `assessor-agent-<version>-<platform>.<ext>` (`...-<platform>-install.sh` for the script), where `<platform>` is the target without `bun-`. The `.tar.gz` archives stay, for manual and air-gapped installs.

### What is installed, and where

Every installer installs the release archive's tree for its target: `<target>/aa` (or `aa.exe`) and the shared files beside it (guides, SBOM, licence report and texts, third-party notices, `SHA256SUMS`). `aa doctor`'s bundle check therefore works after any install, exactly as for the offline bundle. The `SHA256SUMS` inside an installer is the draft's, written before the installers existed; it lists every file the installer installs. The release's final `SHA256SUMS` also lists the installers.

| Installer | Program files | `aa` on `PATH` |
|---|---|---|
| `.msi`, per user (default, no admin) | `%LOCALAPPDATA%\Programs\Assessor Agent` | the binary's folder added to the user's `PATH` |
| `.msi`, per machine (`ALLUSERS=1`) | `%ProgramFiles%\Assessor Agent` | added to the machine's `PATH` |
| `.pkg` | `/usr/local/assessor-agent` | link `/usr/local/bin/aa` |
| `.deb`, `.rpm`, `.apk` | `/opt/assessor-agent` | link `/usr/bin/aa` |
| `install.sh` (no root) | `~/.local/lib/assessor-agent` | link `~/.local/bin/aa` (warns if not on `PATH`) |
| `install.sh --system` | `/usr/local/lib/assessor-agent` | link `/usr/local/bin/aa` |

Settings and engagements stay where they are today (the data root: `AA_DATA_DIR`, else the platform default). No installer reads, writes or removes them. The install folders never overlap the data root.

The `.msi` also adds a Start menu shortcut, "Assessor Agent", that opens `aa` in the default terminal (Windows Terminal where it is the default, else the console host). One definition of names, paths and the payload lives in `tools/release/src/installer/layout.ts`; the Linux formats share one more, `linux.ts`.

### Packaging tools

CI only, never project dependencies, pinned by version and SHA-256 in `release.yml` like minisign:

- **WiX Toolset 5.0.2** (`.msi`), from the `wix` and `WixToolset.UI.wixext` NuGet packages, each checked by SHA-256 and installed from a local folder only. 5.0.2 is the last release before WiX's Open Source Maintenance Fee (v6 and later).
- **nfpm 2.49.2** (`.deb`, `.rpm` and `.apk`) from its GitHub release tarball. This replaces the `dpkg-deb`, `rpmbuild` and `abuild`/`apk-tools` the epic proposed: one tool builds all three formats from one definition (the DRY rule), needs no root and no Alpine container, and sets every file time from SOURCE_DATE_EPOCH.
- `pkgbuild` and `productbuild` come with the macOS runner.
- `install.sh` needs no tool: `tools/release` writes it, with its own reproducible tar and gzip.

The approval of these pins is asked for in the pull request (Package decisions, Supply chain).

### Signing: deferred

There are no signing certificates yet, so **v0.2.1's installers are unsigned**. Windows SmartScreen and macOS Gatekeeper warn that the publisher cannot be verified, and every installer and `docs/install.md` say so. Until then:

- Every installer is listed in the release's `SHA256SUMS`, which is signed with minisign when the `release` environment holds the key (as for the archives). Users check the file against it before running it (`docs/install.md`).
- The `.deb`, `.rpm` and `.apk` get no native signature; the `.apk` installs with `apk add --allow-untrusted`.
- When certificates exist: Authenticode with an RFC 3161 time stamp for the `.msi` in `sign-windows`; `productsign` with the Developer ID Installer certificate, `notarytool` and `stapler` for the `.pkg` in `sign-macos`. Each step will run only when its secrets exist, as for the binaries. That is a follow-up to #216 and #217.

### Reproducibility

The binaries inside every installer are the draft's, byte for byte: the reproducible build's on a dry run, the signed ones on a tag run. `SHA256SUMS.reproducible` still covers the unsigned binaries.

- `install.sh` is reproducible bit for bit (sorted entries, owner root, SOURCE_DATE_EPOCH times, gzip with no time and a fixed OS byte); a test checks it.
- `.deb`, `.rpm` and `.apk` take every time from SOURCE_DATE_EPOCH through nfpm; they are expected to rebuild identically but are not compared in CI.
- `.msi` and `.pkg` embed build-time data (package codes, archive times) and are not reproducible. They are checked by installing them (below) and by comparing the installed binary with `SHA256SUMS` (`aa doctor`'s bundle check).

### Hand-off to setup

Every installer ends in `aa setup` (below) for the logged-in user, in a terminal:

- `.msi`: the last dialog's "Run setup now" box (on by default) runs `aa.exe setup` as the user, who gets a new terminal window. A silent install (`/qn`) shows no dialog and runs nothing.
- `.pkg`: the post-install script runs as root with no terminal, so it never runs setup itself. In the Installer app only (not `installer -pkg`, which sets `COMMAND_LINE_INSTALL`), it opens Terminal as the user at the console (`launchctl asuser`) running `aa setup`. The last page says how to start it otherwise.
- `.deb`, `.rpm`, `.apk`: the package manager runs scripts as root with no terminal; the post-install script only prints "Run aa setup".
- `install.sh`: runs `aa setup` when stdin and stdout are a terminal, unless `--non-interactive`.

### `aa setup`

A guided screen in the Phase 12 app (`packages/ui` shell): welcome, model server (llama.cpp by default, or Ollama, vLLM or an OpenAI-compatible server; hosted providers only with `--allow-hosted`), models per role (the model picker's list, `chooseOffered`), OS keychain (the doctor's check), `aa doctor --offline` in place, and a summary. `/setup` runs it again inside the app.

**It stores nothing.** A model is configured per engagement, in the engagement's sealed audit log (`model.configured`); there is no machine-wide model setting and this decision adds none (no new config format). Setup checks the answers and prints the `aa init` and `aa model set` commands that record them; at its end it offers to create an engagement. A second run shows what it finds then. A hosted provider is never contacted by setup (it holds no key); `aa init` checks it, and refuses it for OS, P, S and TS (Amendment A1). A local server is asked for its models under the strictest policy (TS, no plain http to the LAN). `aa setup --non-interactive` takes the answers from flags or `--from <file>` (`SetupAnswers` in `packages/core`) for silent installs and CI; an unreachable server is reported, not a failure, since silent installs run before the server starts.

### Upgrade and uninstall

- `.msi`: a fixed UpgradeCode per architecture with a major upgrade, so a newer `.msi` replaces the older one. Uninstall (Apps & features, or `msiexec /x`) removes the files, the `PATH` entry and the shortcut.
- `.pkg`: the pre-install script removes the old program folder first. `sudo /usr/local/assessor-agent/uninstall.sh` removes the link, the folder and the package receipt (`pkgutil --forget`).
- Linux packages: the package manager upgrades and removes; every folder is in the package, so a remove leaves nothing behind.
- `install.sh`: replaces the program folder on a re-run; `--uninstall` removes it and the link (only if the link points into it).
- An archive install (v0.2.0 and earlier) is not touched: the installers use other folders, and the data root is shared, so settings and engagements carry over.

### Checks

The `installer-check` job installs every installer silently on its own platform with networking blocked (`unshare --net`, `pf` for `nobody`, a Windows firewall rule, `--network none` for the `.rpm` in fedora and the `.apk` and musl `install.sh` in Alpine), runs `aa --version`, `aa doctor --offline --json` (with `bundle`, `sandbox` and `ocr` ok, as in `bundle-check`; `sandbox` is left out in containers) and `aa setup --non-interactive`, installs again over itself, uninstalls, and checks that the binary, link or `PATH` entry, shortcut and receipt are gone while a file in the data root remains. Only then do the installers join the draft and `SHA256SUMS`. On macOS it also runs the JIT probe on the installed binary. An upgrade from an earlier installer can be checked from v0.2.2, the first release with one to upgrade from.

### Rules

No installer makes a network call, adds telemetry or an update check, or writes client data. `install.sh` has no `curl` or `wget`.

## Consequences

- A release has 14 more files. `assets` attaches them next to the archives and never puts them inside one.
- Until certificates exist, users see an unverified-publisher warning; the docs say how to check the file instead.
- The pull request carrying Phase 13 is one change across `tools/release`, `apps/cli`, `packages/core`, the release workflow and docs, larger than the usual 400 lines, because the product owner asked for one pull request.
