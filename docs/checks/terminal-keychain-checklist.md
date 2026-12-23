# Issue #225 items 1 and 2: real terminals and keychain prompts

A checklist for a person at real machines. Fill in the results tables, then copy them into
`docs/decisions/0001-platform-spike.md`, section "Follow-up, 19 December 2026", replacing the two
"still needs a person" rows.

Use the v0.6.0 release once it is out, or a draft build from the Release workflow. Use a
throwaway NC engagement with synthetic data only, and destroy it at the end.

## Before you start (every machine)

1. Install `aa` from the installer or the offline bundle for that platform.
2. Run `aa --version` and write the version in the table.
3. Run `aa init`, choose **NC**, name it `terminal-test`, and give it a throwaway passphrase.
   Let it store the key in the keychain when it asks.
4. Run `aa doctor` and note what the `keychain` line says.

`aa review` lists every control in scope, so it works without a model or any evidence.

## Item 1: terminals

Do this in each terminal in the table. On Windows, test both x64 and arm64 machines.

1. Make the window about 100 columns wide, then run `aa review`.
2. **Glyphs:** the boxes and lines are drawn with clean corners and no `?`, boxes or broken
   characters.
3. **Colour:** the status words are coloured.
4. **Keys:** try each one and check that it does what it says:
   - Up and Down, and `j` and `k`: move
   - Page Up and Page Down: page
   - Home and End, and `g` and `G`: first and last control
   - `?`: help opens, Esc closes it
   - `e`: set an outcome; type a justification, press Enter
   - `f` and `o`: filter by status and by outcome
   - `[` and `]`: scroll the evidence pane
   - `q`: quit
5. **Resize:** with the screen open, drag the window narrower (about 60 columns), then wider
   (about 160). The screen redraws to fit, with no leftover text or wrapped boxes.
6. **No colour:** quit, set `NO_COLOR`, and run `aa review` again. Nothing is coloured, and
   everything else still works.
   - PowerShell 7 and Windows PowerShell 5.1: `$env:NO_COLOR = "1"`, and afterwards
     `Remove-Item Env:NO_COLOR`
   - cmd.exe: `set NO_COLOR=1`, and afterwards `set NO_COLOR=`
   - macOS Terminal: `NO_COLOR=1 aa review`
7. Now run `aa tui`. It opens on the conversation screen, not the review screen.
   - Check glyphs, colour and resize (steps 2, 3 and 5) on the conversation screen.
   - Ctrl-K opens the command palette and typing narrows it; Esc closes it.
   - Press Ctrl-R to open the review screen, then repeat the keys in step 4 there, all but `q`.
   - Press `q` to leave the review screen: you are back in the conversation, and `aa tui` is
     still running.
   - Ctrl-L clears the conversation.
   - Ctrl-D on an empty input locks and quits `aa tui`.
   - Quit, set `NO_COLOR` as in step 6, and run `aa tui` again: nothing is coloured.

### Results: terminals

Write pass, fail or "n/a", with a short note for anything odd.

| Terminal | Arch | aa version | Glyphs | Colour | Keys | Resize | NO_COLOR | aa tui | Notes |
|---|---|---|---|---|---|---|---|---|---|
| Windows Terminal | x64 | | | | | | | | |
| Windows Terminal | arm64 | | | | | | | | |
| PowerShell 7 (own window) | x64 | | | | | | | | |
| PowerShell 7 (own window) | arm64 | | | | | | | | |
| Windows PowerShell 5.1 | x64 | | | | | | | | |
| Windows PowerShell 5.1 | arm64 | | | | | | | | |
| cmd.exe (conhost) | x64 | | | | | | | | |
| cmd.exe (conhost) | arm64 | | | | | | | | |
| macOS Terminal | arm64 | | | | | | | | |
| macOS Terminal | x64 | | | | | | | | |

"Own window" means PowerShell started from its own shortcut, not a tab in Windows Terminal, so
it runs in conhost.

## Item 2: keychain prompts

### macOS, signed and notarised build

The v0.6.0 binaries are not code-signed yet, because the certificates are still missing (#225
section 7). So this row can only be done once a signed and notarised build exists. Until then,
an ad-hoc signed build shows how the prompt looks, but not how "Always allow" survives an update.

1. `aa lock`, then `aa unlock`. Note the exact prompt text and the app name it shows.
2. Choose **Always allow**. Run `aa lock` and `aa unlock` again: there is no prompt this time.
3. Install a newer signed build over it (or the same version, re-signed). Run `aa unlock`:
   note whether it prompts again, and what it says.
4. Bring the prompt back before testing Deny: run `aa lock`, open Keychain Access, find the `aa`
   entry, and on its **Access Control** tab remove `aa` from the apps that are always allowed,
   then save.
5. Run `aa unlock`. When the prompt shows, choose **Deny**, and check that `aa` falls back to
   asking for the passphrase.

### Windows, roaming profile

`aa` stores its key with `persist: "local"`, so the key should stay on this machine.

1. On a domain account with a roaming profile, create the engagement as above.
2. Sign out, then sign in on a second domain machine with the same account.
3. Copy the engagement folder across and run `aa unlock` there. It should ask for the
   passphrase, because the key did not roam. If it unlocks with no passphrase, the key roamed:
   note that as a fail.
4. Open Credential Manager on the second machine: there is no `aa` entry.

### Linux desktop with KDE Wallet

1. On KDE Plasma with KDE Wallet (and no GNOME Keyring), run `aa doctor`. The `keychain` check
   is ok.
2. Create the engagement, `aa lock`, `aa unlock`. Note whether KDE Wallet asks to open and what
   it says. The second unlock needs no passphrase.
3. Close the wallet in KDE Wallet Manager, then `aa unlock`: it asks the wallet to open again,
   or falls back to the passphrase.

### Results: keychain

| Check | Machine and OS version | aa version | Result | Prompt text, and notes |
|---|---|---|---|---|
| macOS: first prompt and Always allow | | | | |
| macOS: after an update changes the signature | | | | |
| macOS: Deny (after removing Always allow) falls back to the passphrase | | | | |
| Windows: key does not roam | | | | |
| Linux KDE Wallet: doctor and unlock | | | | |
| Linux KDE Wallet: closed wallet | | | | |

## When you finish

Run `aa destroy` on `terminal-test` on every machine. On Windows, check Credential Manager; on
macOS, Keychain Access; on KDE, KDE Wallet Manager: the `aa` entry is gone.
