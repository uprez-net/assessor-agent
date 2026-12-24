# 0014: Updates from inside the app

- **Status:** accepted (product owner, 24 December 2026: when GitHub may be asked, and that the platform's installer does the install)
- **Amends:** P1, the guardrail on network access and PRD SR-2, through BUILD-SPEC Amendment A7

## Context

Nobody running `aa` could tell that a newer version was out, or get it without going to GitHub, choosing the right file, checking it by hand and running it. P1 and SR-2 allowed no update check at all. The product owner asked that the CLI, the terminal app and the desktop app can each check for an update, show what changed, and install it on a yes.

## Options weighed

1. **Tauri's updater plugin.** Covers the desktop app only, needs new dependencies, another signing key and a manifest on every release, and would replace the app without the `aa` engine beside it. Rejected.
2. **Replace the `aa` file in place.** Fast, but goes behind the package manager's, Windows Installer's and macOS's back, needs its own rollback, and leaves the desktop app behind. Rejected.
3. **Download the release's own installer, check it, run it.** The installers of decision 0009 already upgrade in place on every platform and are tested in CI. Chosen.

## Decision

**When GitHub is asked.** Only when a person asks (`aa update`, `/update`, **Check for updates**), or once at each start if they turned that on: the desktop setting "Check for updates when the app starts", or `AA_UPDATE_CHECK=1` for the terminal app. Both are off by default. No other command, and no installer, ever makes this call.

**What is contacted, and what is sent.** `packages/llm/src/releases/` is the only code that does it:

| Host | For |
|---|---|
| `api.github.com` | the project's list of releases, with their notes |
| `github.com` | a release's files, by version and name |
| `release-assets.githubusercontent.com` | where GitHub redirects a file's download; the only redirect followed, and once |

Requests are `https` GETs with checked certificates and a fixed user agent. They carry no version, platform, identifier, key or cookie. GitHub sees the network address and which file was fetched, as it does for a browser. Replies are cut off by size, and a server that goes silent ends the request.

**What is shown.** Every release newer than this one with its changelog, newest first. The notes are unsigned text from the network, so they are length-capped, made terminal-safe, and drawn as text: no HTML, no links. A release whose signed files are not attached yet is shown but not offered.

**What is trusted.** Only a file this chain covers is ever run, and the chain is checked in this order:

1. `SHA256SUMS.minisig` must verify over `SHA256SUMS` with the project's minisign 2 key, which is built into the binary (`apps/cli/src/update/release-key.ts`) and published in `SECURITY.md`.
2. The signature's trusted comment, which it covers, must name the version being installed. An older signed release served under a newer name is refused, and an update never goes to an older version.
3. The installer is downloaded, hashed on the way, and must match its line in the signed `SHA256SUMS`.

Anything else is `SECURITY_UPDATE_REFUSED` (exit code 2), and the download is deleted.

minisign 2 signs with SLH-DSA-SHA2-128s (FIPS 205), which neither Bun nor Web Crypto has. `packages/crypto/src/slh-dsa.ts` verifies it, over the SHA-256 the package already uses. It handles public data only, cannot sign, and is tested against a real release of this project and against signatures made by minisign's own code. A dependency was not needed.

**How it installs.** The binary's own folder tells which installer put it there, and that one is run again, with the desktop app if it is installed:

| Installed with | Runs | Asks for rights |
|---|---|---|
| `.msi` | `msiexec /i … /passive` | Windows (UAC), for a machine-wide install |
| `.pkg` | `installer -pkg … -target /` | `sudo`, or macOS's dialog from the desktop app |
| `.deb`, `.rpm`, `.apk` | `apt-get`, `dnf` or `rpm`, `apk` | `sudo` or `doas`, or `pkexec` from the desktop app |
| `install.sh` | `sh … --non-interactive` | only with `--system` |

A copy no installer placed (an unpacked archive, or source) is told where to get the new version instead. The engagement is locked and audited first. The installer is started by `packages/sandbox`, the one package that may start a process (decision 0005), by absolute path, with no shell, and with none of this process's other environment variables, so no API key reaches it.

## Accepted risk

- **The installers are still not code-signed** (decision 0009). The minisign chain covers an update made from the app. Windows may still name the publisher as unknown in its prompt.
- **The verified file waits in the user's own data folder** (0700, file 0600) between the check and the install. Something already running as that user could swap it. That attacker is out of scope in the threat model, and could as well replace a per-user `aa`.
- **`apk` runs with `--allow-untrusted`,** as in the install guide: the `.apk` carries no signature of its own. The signed `SHA256SUMS` covers it.
- **Losing or changing the key.** A binary knows one key. `docs/release.md` says how to change it; versions from before the change refuse later releases and must be updated by hand once.

## Consequences

- A release can be installed from the app only if it is signed and has every installer. The release workflow already does both.
- The release's file names, install folders and package ids are defined once, in `packages/core/src/release-files.ts`, for the release tool and the updater alike.
- Air-gapped machines lose nothing: every other command still works with no network, and the offline bundle stays the way to update them.
