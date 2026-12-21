# The desktop app

The Assessor Agent desktop app is a window around the same `aa` engine that the terminal uses.
Every screen calls the same code as its `aa` command, so the audit records, the hosted-provider
rule and the review-only outcomes are the same in both. The app holds no keys and does no
assessment work itself: it starts `aa` as a child process and talks to it over that process's
standard input and output (decision 0010).

It is optional. A CLI-only install stays as it is, and everything the app does can still be done
with `aa` commands or `aa tui`.

## Install

Each installer offers the app as an extra, off unless you choose it: "Desktop app" on the Windows
feature page and the macOS Customise page, the `assessor-agent-desktop` package beside the CLI's
`.deb` or `.rpm`, or `--desktop` for `install.sh`. [docs/install.md](install.md#the-desktop-app-optional)
has the table, the silent-install options and what each platform needs (WebView2 on Windows,
WebKitGTK 4.1 on Linux). The app is built for Windows x64, macOS (Apple silicon and Intel) and
glibc Linux x64.

The installers are unsigned for now, so Windows and macOS warn that the publisher cannot be
verified. Check the file against the release's `SHA256SUMS` before you run it.

## First run

The first launch opens **First-run setup**: the same steps as `aa setup` (checking this machine,
the model server, a first engagement), each explained in a sentence. You can load answers from a
JSON file, as `aa setup --from` does, or choose **Skip for now** and set things up later from
Settings.

## The screens

The sidebar lists every screen. The ones that need an engagement open say so until one is.

| Screen | What it does | Same as |
|---|---|---|
| Home | Lists engagements; open one (keychain, passphrase or recovery code), make one with the new engagement form, or destroy one | `aa init`, unlock, `aa destroy` |
| Ask | Questions with verified source citations, plus keyword and semantic search. Up and Down recall earlier questions | `aa ask`, `aa search` |
| Evidence | Drop files or folders to ingest them, the evidence library, each item's pieces, index rebuild | `aa ingest`, `aa index rebuild` |
| Analysis | Mapping, gaps, controls in scope and their changes, scope changes | `aa map`, `aa gaps`, `aa controls` |
| Review | Accept, edit or reject each proposal, with a justification for each edit and reject, and record a control's details | `aa review` |
| RFIs | The RFI log: add, answer, close, list | `aa rfi` |
| Memory | Notes the engagement keeps: add, search, edit, remove | `aa memory` |
| Outputs | Exports, the sealed pack and audit checks; Reveal in folder for anything written | `aa export`, `aa seal`, `aa audit verify` |
| Models | The models in force, change them, test them, forget a stored key | `aa model` |
| Settings | Theme, text size, idle lock, data folder, your name, rule settings, setup again | `aa rules`, `aa setup` |
| System | Checks of this machine, a support report with no client data, help and About | `aa doctor`, `aa support` |

The command palette (Ctrl-K, or Cmd-K on a Mac) lists every action the terminal app has, found by
the same fuzzy match. Each opens as a form with the same choices as its flags.

Ask shows verified quotes with source coordinates such as attachment paths, pages, lines and cells. Enter an **Assessment cutoff** for a policy review or specify an unambiguous ISO date in the question. If the retrieved evidence is insufficient, search by exact identifier, rephrase the question or add evidence. When the engine withholds a draft, the screen displays the guard reason and directs you to the source. If the provider fails, check the model configuration.

## Shortcuts

| Keys | Does |
|---|---|
| Ctrl-K or Cmd-K | Open the command palette |
| Ctrl-Shift-L or Cmd-Shift-L | Lock the engagement |
| Ctrl-Q or Cmd-Q | Lock and quit |
| F1 | Help and shortcuts |
| Esc | Close a dialog, or cancel a question |
| Tab, Shift-Tab | Move between controls |

The Review screen uses the terminal review screen's keys; F1 lists them. Everything can be done
from the keyboard, and every screen is checked against WCAG 2.2 AA in the end-to-end test.

## Where data lives

- **Engagements** are in the same data folder as `aa` uses, encrypted exactly as the terminal
  leaves them. Settings can point the app at another folder, as `--data-dir` does.
- **The app's own settings** (theme, text size, idle minutes, the data folder and whether setup
  was finished) are kept in the webview's local storage under one key. They say nothing about any
  client.
- **The window's size and position** are kept in `window.json` in the app's config folder.

## What is never stored

- No engagement name, evidence, question, answer, proposal or audit entry is written by the app.
  It holds them in memory while an engagement is open and drops them when the engagement locks,
  by hand, on quit or by the idle lock.
- Passphrases, recovery codes and API keys are typed into masked fields, sent to the engine once
  and cleared from the form. The app never echoes them, logs them or keeps them.
- Your name for the review records is kept for the session only, as in the terminal app.
- The webview loads only the app's bundled files: no web page, no update check, no telemetry.
  Links to other sites, new windows and deep links are refused, and developer tools are off in
  release builds. On Windows the webview keeps its profile in the app's own folder and writes no
  crash dumps.

The end-to-end test makes an engagement, ingests the synthetic evidence pack, searches it, asks
about it, maps, reviews, raises and closes an RFI, exports and seals, then locks and searches the
data folder and the webview's own storage for the engagement's name and passphrase in clear.
Neither may be found.

## Hosted model providers

As in the terminal, a hosted provider can be used only for a non-classified (NC) engagement. The
new engagement form offers one only for NC, and the engine then asks for your consent, which is
the same as `--allow-hosted` and is recorded in the audit log. OFFICIAL: Sensitive, PROTECTED,
SECRET and TOP SECRET engagements are refused with exit code 2, checked when the engagement is
made and before every model call.

An API key is kept in the OS keychain or read from an environment variable. A desktop app started
from the Start menu, the Dock or an app launcher does not see variables set in a shell profile, so
use the keychain there or see [providers.md](providers.md#where-the-api-key-is-kept).
