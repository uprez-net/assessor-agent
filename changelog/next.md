---
bump: patch
---

v0.2.1 adds an installer for every platform and a guided first-run setup (Phase 13, #213).
Engagements and settings from v0.2.0 carry over unchanged.

### Added

- **Installers.** Each release now has a native installer next to the archives: `.msi` for
  Windows, `.pkg` for macOS, `.deb`, `.rpm` and a self-extracting `install.sh` for Linux, and
  `.apk` and `install.sh` for Alpine. Each puts `aa` on your `PATH`, then opens `aa setup`.
  Upgrading or uninstalling never touches your settings or engagements. See
  [docs/install.md](../docs/install.md) (`INSTALLERS.md` in the bundle) (#214 to #221)
- **The installers are not code-signed yet.** Windows and macOS warn that the publisher cannot be
  verified. Check each installer against the release's `SHA256SUMS` before you run it; the
  archives and `INSTALL.md` remain for air-gapped machines (decision 0009)
- **`aa setup`**: a guided screen that checks the model server and lists its models, lets you
  choose the chat and embeddings models, checks the OS keychain and runs `aa doctor --offline`,
  then shows the `aa init` and `aa model set` commands to record your choices. It stores nothing.
  `/setup` runs it again inside the app; `aa setup --non-interactive` (flags or `--from <file>`)
  runs the same checks for silent installs (#215)
