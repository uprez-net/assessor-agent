# Installing on Windows

For Windows 10 and 11, on Intel/AMD (x64) and ARM (arm64). You need no administrator rights for your
own account.

> [!WARNING]
> **The installer is not signed.** The project has no code-signing certificate yet, so Windows does not
> recognise the publisher and will warn you, or may not trust the file at all. Check the file first, as
> in step 2. If your organisation blocks unsigned installers, ask your IT team.

## 1. Download

Get the `.msi` for your computer from the
[download page](https://uprez-net.github.io/assessor-agent/#download) or the
[releases page](https://github.com/uprez-net/assessor-agent/releases/latest):

| Your computer | File |
|---|---|
| Intel or AMD (most PCs) | `assessor-agent-<version>-windows-x64.msi` |
| ARM, such as a Snapdragon laptop | `assessor-agent-<version>-windows-arm64.msi` |

Not sure? Open **Settings**, **System**, **About** and read **System type**. Download `SHA256SUMS` from
the same release too. The desktop app comes only with the x64 installer.

Your browser may say the file isn't commonly downloaded. Choose to keep it, then check it.

## 2. Check the file

Open PowerShell in your Downloads folder and put your file's name in the first line:

```powershell
$file = "assessor-agent-<version>-windows-x64.msi"
(Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
(Select-String -Path SHA256SUMS -SimpleMatch "  $file").Line.Split(" ")[0]
```

The two lines must be the same. If they differ, don't run the file: download it again, and if it still
differs, [report it](../SECURITY.md).

To prove `SHA256SUMS` itself is the project's, check its signature with minisign, as
[Choosing an installer](install.md#1-check-the-file) shows.

## 3. Run it

1. Double-click the `.msi`.
2. If you see **Windows protected your PC**, choose **More info**, then **Run anyway**.
3. On the feature page, choose **Desktop app** if you want a window as well as the terminal command. It
   is off unless you choose it.
4. On the last page, leave **Run setup now** ticked and choose **Finish**.

The installer puts the program in `%LOCALAPPDATA%\Programs\Assessor Agent`, adds `aa` to your `PATH` and
adds **Assessor Agent** to the Start menu.

To install for everyone on the computer, run this from an administrator's terminal. It installs in
`%ProgramFiles%\Assessor Agent` instead:

```powershell
msiexec /i assessor-agent-<version>-windows-x64.msi ALLUSERS=1
```

## 4. Set it up

Setup opens by itself: in the desktop app if you chose it, otherwise in a terminal. It asks where your
model server is and checks the installation.

![The first page of setup in the desktop app](images/setup-welcome.webp)

To check it yourself, open a **new** terminal, so it picks up the changed `PATH`, and run:

```powershell
aa --version
aa doctor --offline
```

On Windows the `permissions` check says `skipped`, which is expected: `aa` relies on your profile's own
permissions. Next: [Getting started](getting-started.md).

## Install without questions

For managed computers:

```powershell
msiexec /i <file>.msi /qn                     # your account, no desktop app
msiexec /i <file>.msi /qn ALLUSERS=1          # all users, needs administrator rights
msiexec /i <file>.msi /qn INSTALLDESKTOP=1    # with the desktop app (x64)
```

## Remove it

Use **Settings**, **Apps**, **Installed apps**, **Assessor Agent**, **Uninstall**, or
`msiexec /x <file>.msi /qn`. To remove only the desktop app, change the install there instead.

Your engagements stay in `%LOCALAPPDATA%\Assessor Agent`.
[Updating and removing](updating.md#erase-your-data) says how to erase them.

## If something goes wrong

| What you see | What to do |
|---|---|
| `aa` is not recognised | Open a new terminal. The old one still has the old `PATH` |
| The installer is blocked with no **Run anyway** | Your organisation's policy blocks it. Ask your IT team, or use the [archive](offline-install.md) if they allow it |
| "A newer version is already installed" | Uninstall the newer version first if you really want the older one |
| The desktop app opens blank or not at all | It needs Microsoft Edge WebView2, which is part of Windows 11 and current Windows 10. Install it from Microsoft, then open the app again |
| "This key is too long for the Windows keychain" | Put the key in an environment variable and give `aa` the variable's name |
