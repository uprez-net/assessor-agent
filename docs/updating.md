# Updating and removing

Your engagements and settings live apart from the program. Updating or uninstalling never touches them.

## Update from inside `aa`

If you used an installer, `aa` can update itself (v0.7.0 and later):

- **Desktop app**: **System**, **Updates**, **Check for updates**.
- **Terminal app**: `/update`.
- **Command line**: `aa update`, or `aa update --check` only to look.

![Updates on the System screen](images/system.webp)

It shows what changed in every release since yours and asks before it installs. Then it downloads the
installer for your computer, checks the release's signature and the file's checksum, locks the open
engagement and runs the installer. Your computer may ask for an administrator's password. Nothing is
installed if a check fails.

`aa` asks GitHub for a newer version only when you ask it to. To be told at each start, turn on **Check for
updates when the app starts** in the desktop app's Settings, or set `AA_UPDATE_CHECK=1` before you start
the terminal app.

## Update by hand

Use this on a machine with no internet, or if you would rather run the installer yourself. Download the
newer installer, [check it](install.md#1-check-the-file) and run it over the older version.

A copy unpacked from an archive can't update itself. Unpack the newer archive over the old folder, and
keep the binary's folder next to `SHA256SUMS`, because `aa doctor` checks one against the other.

## After an update

Read the release's notes on the [releases page](https://uprez-net.github.io/assessor-agent/releases/):
they say when you need to do something. So far there is one such step: a search index built by v0.4.0 or
earlier needs `aa index rebuild` once. Keyword search works in the meantime.

An older `aa` can't open an engagement that a newer one has changed. It says the engagement was written by
a newer version. Update that computer too.

## Uninstall

| Platform | How |
|---|---|
| Windows | **Settings**, **Apps**, **Installed apps**, or `msiexec /x <file>.msi /qn` |
| macOS | `sudo /usr/local/assessor-agent/uninstall.sh` |
| Debian, Ubuntu | `sudo apt remove assessor-agent` |
| Fedora, RHEL | `sudo dnf remove assessor-agent` |
| Alpine | `apk del assessor-agent` |
| `install.sh` | `sh <file>-install.sh --uninstall` |
| An archive | Delete its folder and its `PATH` entry |

This removes the program, its `PATH` entry or link, and its menu entry.

## Erase your data

Uninstalling keeps your engagements. To erase one for good, do this **before** you uninstall:

```sh
aa destroy --engagement <id>
```

Or choose **Destroy…** on the desktop app's Home screen. It asks for the passphrase or the recovery code,
erases the keys and then the files, and keeps a small signed record that it did.

> [!CAUTION]
> This can't be undone: once the keys are gone, nobody can read the engagement's data again.

It can't reach copies made earlier: backups, snapshots, sync folders, and anything you wrote out with
`--out`. Remove those yourself, and destroy the recovery code once you no longer need it.

The data folder is where `aa doctor` says it is. By default:

| Platform | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\Assessor Agent` |
| macOS | `~/Library/Application Support/Assessor Agent` |
| Linux | `$XDG_DATA_HOME/assessor-agent`, or `~/.local/share/assessor-agent` |
