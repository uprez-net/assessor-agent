# Installing on Linux

For x64 and arm64. Use the package for your distribution, or `install.sh`, which needs no root and works
on any glibc distribution. Alpine has its own files.

> [!WARNING]
> **The packages are not signed.** Your package manager may warn about that, and Alpine needs a flag to
> go on. Check the file against the release's signed checksums first, as in step 2.

## 1. Download

Get the file for your system from the
[download page](https://uprez-net.github.io/assessor-agent/#download) or the
[releases page](https://github.com/uprez-net/assessor-agent/releases/latest). `uname -m` prints
`x86_64` for x64 and `aarch64` for arm64.

| Your system | File |
|---|---|
| Debian, Ubuntu and relatives | `assessor-agent-<version>-linux-x64.deb` or `-linux-arm64.deb` |
| Fedora, RHEL, SUSE and relatives | `assessor-agent-<version>-linux-x64.rpm` or `-linux-arm64.rpm` |
| Any glibc distribution, no root | `assessor-agent-<version>-linux-x64-install.sh` or `-linux-arm64-install.sh` |
| Alpine | `assessor-agent-<version>-linux-x64-musl.apk` or `-linux-arm64-musl.apk` |
| Alpine, no root | `assessor-agent-<version>-linux-x64-musl-install.sh` or `-linux-arm64-musl-install.sh` |
| The desktop app, as well (x64) | `assessor-agent-desktop-<version>-linux-x64.deb` or `.rpm` |

Download `SHA256SUMS` from the same release too.

## 2. Check the file

In the folder with both files:

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

Each file you downloaded must say `OK`. If one says `FAILED`, don't install it: download it again, and if
it still fails, [report it](../SECURITY.md).

To prove `SHA256SUMS` itself is the project's, check its signature with minisign, as
[Choosing an installer](install.md#1-check-the-file) shows.

## 3. Install

Debian and Ubuntu:

```sh
sudo apt install ./assessor-agent-<version>-linux-x64.deb
sudo apt install ./assessor-agent-desktop-<version>-linux-x64.deb    # only for the desktop app
```

Fedora and RHEL:

```sh
sudo dnf install ./assessor-agent-<version>-linux-x64.rpm
sudo dnf install ./assessor-agent-desktop-<version>-linux-x64.rpm    # only for the desktop app
```

Alpine:

```sh
apk add --allow-untrusted ./assessor-agent-<version>-linux-x64-musl.apk
```

Without root, on any glibc distribution:

```sh
sh assessor-agent-<version>-linux-x64-install.sh
```

| | Program files | The `aa` command |
|---|---|---|
| `.deb`, `.rpm`, `.apk` | `/opt/assessor-agent` | `/usr/bin/aa` |
| `install.sh` | `~/.local/lib/assessor-agent` | `~/.local/bin/aa` |
| `sudo sh …-install.sh --system` | `/usr/local/lib/assessor-agent` | `/usr/local/bin/aa` |

`install.sh` checks its own contents before it installs, and says so if `~/.local/bin` is not on your
`PATH`. On x64 it offers the desktop app too.

## 4. Set it up

`install.sh` starts setup when it finishes. After a package, run it as yourself, not as root:

```sh
aa setup
aa doctor --offline
```

On a server with no desktop session, the `keychain` check says `skipped`. That is expected: `aa` asks for
the passphrase at each unlock. Next: [Getting started](getting-started.md).

![The terminal app, open on an engagement](images/tui-open.webp)

## Install without questions

```sh
sudo apt install -y ./<file>.deb
sudo dnf install -y ./<file>.rpm
sh <file>-install.sh --non-interactive            # add --desktop for the desktop app (x64)
```

## Remove it

```sh
sudo apt remove assessor-agent                    # Debian, Ubuntu
sudo dnf remove assessor-agent                    # Fedora, RHEL
apk del assessor-agent                            # Alpine
sh <file>-install.sh --uninstall                  # install.sh, with --system if you used it
```

Your engagements stay in `~/.local/share/assessor-agent`, or in `$XDG_DATA_HOME/assessor-agent` if that
is set. [Updating and removing](updating.md#erase-your-data) says how to erase them.

## If something goes wrong

| What you see | What to do |
|---|---|
| `aa: command not found` after `install.sh` | Add `~/.local/bin` to your `PATH`: `export PATH="$HOME/.local/bin:$PATH"` in `~/.profile`, then sign in again |
| "the payload does not match its SHA-256" | The download is damaged. Download `install.sh` again |
| The desktop app does not start | It needs WebKitGTK 4.1. The `.deb` and `.rpm` pull it in; with `install.sh`, install it from your distribution |
| No desktop app for arm64 or Alpine | It is not built for them. Use [the terminal app](tui.md), which does the same work |
| `aa` does not start on Alpine | Use the `-musl` file, and install `libstdc++` and `libgcc` |
