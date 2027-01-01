# Installing on macOS

For Macs with Apple silicon (M1 and later) and Intel Macs. The installer asks for an administrator's
password, because it installs for the whole computer.

> [!WARNING]
> **The installer is not signed or notarised.** The project has no Apple Developer ID yet, so macOS says
> it cannot check the app and will not open it on a double-click. Check the file first, as in step 2. If
> your organisation manages your Mac, it may not allow this at all: ask your IT team.

## 1. Download

Get the `.pkg` for your Mac from the
[download page](https://uprez-net.github.io/assessor-agent/#download) or the
[releases page](https://github.com/uprez-net/assessor-agent/releases/latest):

| Your Mac | File |
|---|---|
| Apple silicon (M1 and later) | `assessor-agent-<version>-darwin-arm64.pkg` |
| Intel | `assessor-agent-<version>-darwin-x64.pkg` |

Not sure? Open the Apple menu, **About This Mac**. "Chip: Apple" means Apple silicon; "Processor: Intel"
means Intel. Download `SHA256SUMS` from the same release too.

## 2. Check the file

In Terminal:

```sh
cd ~/Downloads
shasum -a 256 --check --ignore-missing SHA256SUMS
```

Your file must say `OK`. If it says `FAILED`, don't open it: download it again, and if it still fails,
[report it](../SECURITY.md).

To prove `SHA256SUMS` itself is the project's, check its signature with minisign, as
[Choosing an installer](install.md#1-check-the-file) shows.

## 3. Open it

1. Double-click the `.pkg`. macOS says it can't check it for malicious software. Choose **Done**.
2. Open **System Settings**, **Privacy & Security**, scroll to **Security** and choose **Open Anyway**
   beside the file's name. Confirm, and give your password if asked.
3. Go through the installer. Choose **Customise** if you want the **Desktop app** as well as the terminal
   command: it is off unless you choose it.

On older versions of macOS you can Control-click the file, choose **Open**, then **Open** again instead
of steps 1 and 2.

The program goes in `/usr/local/assessor-agent`, with `aa` linked at `/usr/local/bin/aa`. The desktop app
goes in Applications.

## 4. Set it up

When the installer finishes, setup opens: in the desktop app if you chose it, otherwise in Terminal. It
asks where your model server is and checks the installation.

![Setup checking the installation](images/setup-installation.webp)

To check it yourself, open a new Terminal window and run:

```sh
aa --version
aa doctor --offline
```

The first time `aa` uses the keychain, macOS may ask to allow it. Next:
[Getting started](getting-started.md).

## Install without questions

```sh
sudo installer -pkg <file>.pkg -target /
```

To include the desktop app, add `-applyChoiceChangesXML desktop-choices.xml` with the project's
[choices file](../tools/release/macos/desktop-choices.xml).

## Remove it

```sh
sudo /usr/local/assessor-agent/uninstall.sh
```

This removes the program, the `aa` link and the desktop app. To remove only the desktop app, move
**Assessor Agent** from Applications to the Bin.

Your engagements stay in `~/Library/Application Support/Assessor Agent`.
[Updating and removing](updating.md#erase-your-data) says how to erase them.

## If something goes wrong

| What you see | What to do |
|---|---|
| No **Open Anyway** button | It appears only after you try to open the file, and goes away after a while. Double-click the file again, then look again |
| `aa: command not found` | Open a new Terminal window. If it still fails, check that `/usr/local/bin` is on your `PATH` |
| "Bad CPU type in executable" | You have the file for the other kind of Mac. Download the right one |
| The keychain check needs attention | You can go on: `aa` asks for the passphrase each time instead. On an Intel Mac this is a known problem with unsigned releases: see [Intel Macs and the keychain](offline-install.md#macos) |
