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

The first launch opens **First-run setup**: the same steps as `aa setup` (the model server, the
models, the OS keychain and a check of the installation), run by the same code. Each step is a
page in the main pane, with **Continue**, **Back** and **Leave setup** at its foot; Esc goes back
a step. The rail along the top marks each step done, current or to do.

- **Model server** shows a card for each provider in two groups: *On this computer or your
  network* (llama.cpp, Ollama, vLLM and any other OpenAI-compatible server) and *Hosted services,
  NC engagements only* (OpenAI, Anthropic, Gemini, OpenRouter, Vercel AI Gateway). A local server
  is asked for its address, with the usual one filled in; another OpenAI-compatible server for its
  base URL. **Models** then offers the server's chat and embeddings models from its own list, with
  a filter box and badges for kind and "loaded"; the app only reads the list and never loads or
  unloads a model. A
  hosted service needs no address and setup never contacts it: setup holds no key, and you
  choose it when you create an NC engagement.
- **Each check** says **Passed**, **Needs attention**, **Failed** or **Not contacted**, in words,
  with an icon and a colour, and a check that did not pass says what to do next and which guide
  explains it, with **Check again**.
- **The summary** lists what is ready and offers **Create your first engagement**, which opens
  the new engagement form with the provider you chose filled in (at NC for a hosted one).

You can load answers from a JSON file, as `aa setup --from` does, or choose **Skip for now**.
Setup stays reachable from Settings and System (**Run setup again**). It stores nothing.

## The screens

The app has one look in light, dark and high contrast (decision 0013): neutral greys, one filled
button for a view's main action, and colour only for a status, a link or the keyboard focus.
Ask and Review use the whole window and scroll inside themselves; the other screens are one
column. On Windows the engine runs with no terminal window of its own.

At the top of the sidebar, **Run an action** opens the command palette. Below it the sidebar groups the screens: **Engagement** (Home), **Work** (Evidence, Ask, Analysis, Review,
RFIs, Memory), **Deliver** (Outputs) and **App** (Models, Settings, System). Each screen has an
icon, a one-line description under its title, and leads with its main task; each tab says what
it does in one line. The ones that need an engagement open say so until one is. The header shows
the engagement's name, its classification and Lock on one line; the ISM release, the models and
the idle countdown are under its details button. Notices appear above the status line at the foot
of the window and stay until you choose **Dismiss**. With nothing open, Home shows **Get started**.

| Screen | What it does | Same as |
|---|---|---|
| Home | Lists engagements; open one (keychain, passphrase or recovery code), make one with the new engagement form, or destroy one. The form asks the name, the classification, the ISM release (a list of the ones this version bundles, the newest chosen), the provider, then only the address that provider needs: a local server's address, an OpenAI-compatible service's base URL, or nothing for a hosted service | `aa init`, unlock, `aa destroy` |
| Ask | Questions with verified source citations, plus keyword and semantic search. Up and Down recall earlier questions | `aa ask`, `aa search` |
| Evidence | Add files, folders or ZIP archives by dropping them, choosing them, or typing or pasting their paths (one per line), with the parse workers and model requests at once; the evidence library, each item's pieces, index rebuild | `aa ingest`, `aa index rebuild` |
| Analysis | Mapping, gaps, controls in scope and their changes, scope changes | `aa map`, `aa gaps`, `aa controls` |
| Review | Accept, edit or reject each proposal, with a justification for each edit and reject, and record a control's details | `aa review` |
| RFIs | The RFI log: add, answer, close, list | `aa rfi` |
| Memory | Notes the engagement keeps: add, search, edit, remove | `aa memory` |
| Outputs | Exports, the sealed pack and audit checks; Reveal in folder for anything written | `aa export`, `aa seal`, `aa audit verify` |
| Models | A card for the chat model and one for embeddings, each with Change and Forget key; the chat card also has Test. Change asks for the provider, the key, then the model from the provider's list for that role, filtered as you type | `aa model` |
| Settings | Theme, text size, idle lock, data folder, your name, rule settings, setup again | `aa rules`, `aa setup` |
| System | Updates, checks of this machine, a support report with no client data, help and About | `aa update`, `aa doctor`, `aa support` |

The command palette (**Run an action**, Ctrl-K, or Cmd-K on a Mac) lists every action the terminal app has, found by
the same fuzzy match. Each opens as a form with the same choices as its flags. Fields that are
not needed are under **More options**; required fields and any problem stay in view.

## Adding evidence

On the Evidence screen, drop files, folders or ZIP archives on the drop zone, choose them, or
open **Type or paste paths instead** and enter their paths: one per line, with quotes around a
path removed. Enter or **Add** puts them in the list. Each item shows whether it is a folder, a
ZIP archive or a file; a path that does not exist or cannot be read is flagged and is not sent.
The options are shown before anything is listed, and a summary follows the run. The window never
reads a file: only the paths go to the engine, which checks and reads them as `aa ingest` does.

## Updates

System has an **Updates** panel. **Check for updates** asks the project's GitHub releases for a newer
version and shows what changed in each release since yours. **Update to** the new version asks once
more, downloads the installer, checks its signature, locks the engagement and runs the installer;
your computer may ask for an administrator's password. On Windows the app then closes itself so the
installer can replace it; elsewhere, close and reopen the app when it says the new version is
installed.

The app asks GitHub only when you press the button. To have it ask once each time it starts, turn on
**Check for updates when the app starts** in Settings; Home then shows a banner when there is a newer
version. Nothing is installed until you say so.

## Help and the glossary

Every screen, tab, action and field has a one-line description, and the info buttons beside
terms open a short explanation with a link to the glossary. The glossary (System, Help) explains
the words the app uses: ISM release, classification, control, evidence, chunk, embeddings, search
index, map, gaps, proposal, outcome, RFI, scope, seal, audit log, recovery key and hosted
provider. Icon-only buttons, badges and header facts have tooltips, shown on hover or keyboard
focus and closed with Esc. Statuses are never shown by colour alone: each has words and an icon.

Ask shows the answer in parts, each with its verified quotes and their source coordinates such as attachment paths, pages, lines and cells. A part that fails its check is left out, and the answer is marked partial with how many parts were left out and why. What the evidence does not show is listed under **Not shown in the evidence**, and a correction from the policy review check sits under its part, labelled, without changing the model's text. A question asked right after an answer is a follow-up that carries the last two answered turns. Enter an **Assessment cutoff** for a policy review or specify an unambiguous ISO date in the question; otherwise the engagement's assessment date, else today, is used, and the answer says which. If the retrieved evidence is insufficient, search by exact identifier, rephrase the question or add evidence. When the engine withholds a draft, the screen displays the guard reason and directs you to the source. If the provider fails, check the model configuration.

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
- **The app's own settings** (theme, text size, idle minutes, the data folder, whether to check for
  updates at start and whether setup was finished) are kept in the webview's local storage under one key. They say nothing about any
  client.
- **The window's size and position** are kept in `window.json` in the app's config folder.

## What is never stored

- No engagement name, evidence, question, answer, proposal or audit entry is written by the app.
  It holds them in memory while an engagement is open and drops them when the engagement locks,
  by hand, on quit or by the idle lock.
- Passphrases, recovery codes and API keys are typed into masked fields, sent to the engine once
  and cleared from the form. The app never echoes them, logs them or keeps them.
- Your name for the review records is kept for the session only, as in the terminal app.
- The webview loads only the app's bundled files: no web page and no telemetry. When you check for
  updates, the engine asks GitHub, not the window.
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
