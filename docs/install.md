# Installing Assessor Agent: download and run

This guide ships in the release bundle as `INSTALLERS.md` (in the repository it is
`docs/install.md`). Each release has one installer per platform: download it, check it, run it.
The installer puts `aa` on your `PATH` and opens `aa setup`. For an air-gapped machine, or to
install from an archive, follow `INSTALL.md` ([docs/offline-install.md](offline-install.md))
instead. For one system at a time, with every step and what to do when something goes wrong, see the
guides for [Windows](install-windows.md), [macOS](install-macos.md) and [Linux](install-linux.md).

> [!WARNING]
> **The installers are unsigned and unverified for now.** There are no code-signing
> certificates yet: no Authenticode certificate for Windows, no Apple Developer ID for macOS.
> Your device might not trust them: Windows SmartScreen and macOS Gatekeeper warn that the publisher
> cannot be verified.
> **Before you run an installer, check it against `SHA256SUMS` from the same release** (below).
> If you would rather not run an unsigned installer, use the archives and `INSTALL.md`.

Nothing an installer does reaches the network. `aa` has no telemetry. It looks for
updates only when you ask or have turned that on, and reads from a service such as GitHub only when you
start an import. Installing, upgrading and uninstalling never touch your settings or engagements.

## Which file

| Platform | File |
|---|---|
| Windows x64 / arm64 | `assessor-agent-<version>-windows-x64.msi` / `-windows-arm64.msi` |
| macOS Apple silicon / Intel | `assessor-agent-<version>-darwin-arm64.pkg` / `-darwin-x64.pkg` |
| Debian, Ubuntu (x64 / arm64) | `assessor-agent-<version>-linux-x64.deb` / `-linux-arm64.deb` |
| Fedora, RHEL, SUSE (x64 / arm64) | `assessor-agent-<version>-linux-x64.rpm` / `-linux-arm64.rpm` |
| Any glibc Linux, no root needed | `assessor-agent-<version>-linux-x64-install.sh` / `-linux-arm64-install.sh` |
| Alpine (x64 / arm64) | `assessor-agent-<version>-linux-x64-musl.apk` / `-linux-arm64-musl.apk`, or `-linux-x64-musl-install.sh` / `-linux-arm64-musl-install.sh` |

Download `SHA256SUMS` from the same release, and `SHA256SUMS.minisig` when it is there.

## 1. Check the file

When the release has `SHA256SUMS.minisig`, check `SHA256SUMS` first with
[minisign](https://jedisct1.github.io/minisign/) and the project's published public key
(minisign 2.0 or later; the key is also in `SECURITY.md`):

```sh
minisign -Vm SHA256SUMS -x SHA256SUMS.minisig -P U0zzoYJGNULHmAfnC1Ve8FYRkVrNxa9ZXtF1l0rrO/y1vyVL/QBQNeXc
```

Then check the installer against `SHA256SUMS`, in the folder holding both:

```sh
sha256sum --check --ignore-missing SHA256SUMS          # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS      # macOS
```

On Windows (PowerShell), the two hashes printed must be the same:

```powershell
$file = "assessor-agent-<version>-windows-x64.msi"
(Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
(Select-String -Path SHA256SUMS -SimpleMatch "  $file").Line.Split(" ")[0]
```

Do not run an installer whose hash does not match; download it again, and report it if it still
does not match (`SECURITY.md`).

## 2. Run it

### Windows (`.msi`)

Double-click the `.msi`. SmartScreen may say "Windows protected your PC": choose **More info**,
then **Run anyway**, once you have checked the hash. The installer:

- installs for your user only, with no admin rights, in `%LOCALAPPDATA%\Programs\Assessor Agent`;
- adds that folder's `bun-windows-<arch>` to your `PATH` and a Start menu entry "Assessor Agent";
- offers **Run setup now** on its last page, which opens `aa setup` in a terminal.

For all users of the machine (needs admin): `msiexec /i <file>.msi ALLUSERS=1`, which installs in
`%ProgramFiles%\Assessor Agent` and changes the machine's `PATH`.

### macOS (`.pkg`)

Because the package is unsigned, macOS refuses to open it with a double-click. Control-click the
file, choose **Open**, then **Open** again (on recent macOS: try once, then **System Settings >
Privacy & Security > Open Anyway**). The installer puts the program in `/usr/local/assessor-agent`
with `aa` linked at `/usr/local/bin/aa`, and opens Terminal running `aa setup` when it finishes.

### Linux

```sh
sudo apt install ./assessor-agent-<version>-linux-x64.deb      # Debian, Ubuntu
sudo dnf install ./assessor-agent-<version>-linux-x64.rpm      # Fedora, RHEL
```

The packages install in `/opt/assessor-agent` with `aa` at `/usr/bin/aa`. Then run `aa setup` as
your own user (not root).

With no root, or on another distribution:

```sh
sh assessor-agent-<version>-linux-x64-install.sh
```

It checks its own contents against a SHA-256 it carries and refuses to go on if they differ,
installs in `~/.local/lib/assessor-agent` with `aa` at `~/.local/bin/aa` (it warns if that folder
is not on your `PATH`), then runs `aa setup`. `--system` installs in `/usr/local/lib` and
`/usr/local/bin` instead (run it with `sudo`); `--non-interactive` skips `aa setup`.

### Alpine

```sh
apk add --allow-untrusted ./assessor-agent-<version>-linux-x64-musl.apk
```

`--allow-untrusted` is needed because the package is not signed; it needs `libstdc++` and
`libgcc`, which `apk` installs with it. Or use the musl `install.sh` as above.

## 3. `aa setup`

Setup walks through six steps; Esc goes back a step, and you can leave and run `aa setup` again at
any time.

1. **Welcome**: the version, where `aa` is installed, and the licences.
2. **Model server**: llama.cpp's `llama-server` (the default) or Ollama, vLLM or another
   OpenAI-compatible server on this machine or your network, and its address. Setup asks the
   server which models it offers; if the server is not running yet, start it
   (`MODEL-SETUP.md`) and check again, or go on and set it up later. Hosted providers appear only
   with `aa setup --allow-hosted`, are never contacted by setup, and are refused for OS, P, S and
   TS engagements (`PROVIDERS.md`).
3. **Models per role**: the chat model and the embeddings model, from the server's list.
4. **OS keychain**: whether `aa` can keep engagement keys in the OS keychain.
5. **Check**: `aa doctor --offline`, each result shown; a failure names the guide that explains it.
6. **Summary**: what was found, and the commands that record your choices.

Setup stores nothing itself. Models are chosen per engagement, so the summary shows the
`aa init` and `aa model set` commands to use, and offers to create an engagement there and then.
Run `aa` to open the app.

## Silent and managed installs

| Platform | Install | Uninstall |
|---|---|---|
| Windows | `msiexec /i <file>.msi /qn` (add `ALLUSERS=1` for all users) | `msiexec /x <file>.msi /qn` |
| macOS | `sudo installer -pkg <file>.pkg -target /` | `sudo /usr/local/assessor-agent/uninstall.sh` |
| Debian, Ubuntu | `sudo apt install -y ./<file>.deb` | `sudo apt remove assessor-agent` |
| Fedora, RHEL | `sudo dnf install -y ./<file>.rpm` | `sudo dnf remove assessor-agent` |
| Alpine | `apk add --allow-untrusted <file>.apk` | `apk del assessor-agent` |
| `install.sh` | `sh <file>-install.sh --non-interactive` | `sh <file>-install.sh --uninstall` |

A silent install does not start setup. Run the same checks with no questions:

```sh
aa setup --non-interactive --endpoint http://127.0.0.1:8080/v1 --chat-model <name>
aa setup --non-interactive --from answers.json --json
```

`answers.json` may hold `provider`, `endpoint`, `chatModel` and `embeddingsModel`; a flag wins
over the file. It exits 0 when the installation checks pass (an unreachable model server is
reported, not a failure), 1 for a bad answer, and 3 when `aa doctor` finds a failed check.

## The desktop app (optional)

Each installer can also install the Assessor Agent desktop app, which runs the same `aa` it
installs (one copy of the engine). It is off unless you choose it, so a CLI-only install stays as
it is. After a desktop install, the app opens on its first-run setup in place of `aa setup`.

| Platform | Choose it | Silent install with the app | Remove the app alone |
|---|---|---|---|
| Windows x64 | "Desktop app" on the feature page | `msiexec /i <file>.msi INSTALLDESKTOP=1 /qn` | change the install in Apps and features |
| macOS | "Desktop app" on Customise | `sudo installer -pkg <file>.pkg -applyChoiceChangesXML desktop-choices.xml -target /` ([desktop-choices.xml](../tools/release/macos/desktop-choices.xml)) | move `Assessor Agent.app` to the Bin |
| Debian, Ubuntu x64 | also install `assessor-agent-desktop-<version>-linux-x64.deb` | `sudo apt install -y ./<file>.deb ./assessor-agent-desktop-<version>-linux-x64.deb` | `sudo apt remove assessor-agent-desktop` |
| Fedora, RHEL x64 | also install `assessor-agent-desktop-<version>-linux-x64.rpm` | `sudo dnf install -y ./<file>.rpm ./assessor-agent-desktop-<version>-linux-x64.rpm` | `sudo dnf remove assessor-agent-desktop` |
| `install.sh` (glibc x64) | answer y to "Install the desktop app too?" | `sh <file>-install.sh --non-interactive --desktop` | run it again without `--desktop` |

The app needs a system webview: WebView2 on Windows (part of Windows 11 and current Windows 10),
WebKitGTK 4.1 on Linux (the `.deb` and `.rpm` pull it in; `install.sh` says how to get it). It is
built for Windows x64, macOS and glibc Linux x64. Alpine is not offered the app: Tauri's webview has
no musl build. Linux and Windows on arm64 come once there are native runners to build them on.
Uninstalling the CLI removes the app too; your settings and engagements are kept either way.

## Upgrading and uninstalling

From v0.7.0, `aa` can update itself. `aa update` shows what changed in every newer release and asks
before it installs; `/update` in the terminal app and **System > Updates** in the desktop app do the
same. It downloads the installer for your platform from the project's GitHub release, checks the
signature and checksum described above for you, locks an open engagement and runs the installer,
which may ask for an administrator's password. `aa update --check` only looks. A copy unpacked from
an archive cannot update itself.

To upgrade by hand, or on a machine with no internet:

Run the newer installer over the older one: it replaces the program files and keeps your settings
and engagements. An install from a v0.2.0 archive is left where it is; remove its folder and its
`PATH` entry yourself once the installer's `aa` works (`aa --version`).

Uninstalling (table above, or Apps & features on Windows) removes the program files, the `PATH`
entry or `aa` link and the Start menu entry. Your settings and engagements stay in the data folder
(`aa doctor` shows where); use `aa destroy` to erase an engagement.
