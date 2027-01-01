# The interactive app (`aa tui`)

`aa tui` opens Assessor Agent as one full-screen app: you unlock an engagement once, then ask questions about the evidence, run every command, choose models and change settings from the same screen. Running `aa` with no command in a terminal opens it too. The one-shot commands (`aa ask`, `aa map`, `aa export` and the rest) still work exactly as before, and scripts keep using them.

```sh
aa                       # in a terminal: the app
aa tui --engagement e1   # open straight to one engagement's unlock screen
aa tui --data-dir ./data # use another data folder
```

![The terminal app, open on an engagement](images/tui-open.webp)

`aa tui` needs a terminal for both input and output. With either redirected it stops with exit code 1 and says to run the commands one by one.

## The screen

- **Header:** the engagement's name, its classification, the chat and embeddings models and how long until the idle lock.
- **Conversation:** your questions, the model's answers with every quote and its source, and the output of each command you run. It is kept in memory only and is gone when you quit or press Ctrl-L.
- **Input box:** type a question and press Enter, or type `/` for commands.
- **Footer:** the keys you are most likely to need, and what the app is doing now.

Answers are not streamed word by word. The model's answer is shown only after every quote in it has been checked against its source (FR-21), so the footer shows each stage instead: "Searching the evidence", "Asking <model>", "Checking every quote against its source".

![An answer with its sources](images/tui-answer.webp)

An answer comes in parts, each with its own quotes, checked one by one. A part whose quote or claim fails its check, even after one retry, is left out and the answer says how many parts were left out and why ("partial"); the parts that passed are still shown. What the evidence does not show is listed apart, under "Not shown in the evidence". If the policy review check finds a part's dates wrong, the correction appears under that part as "Correction (checked against the cited fields)"; the model's own text stays as it wrote it. Search hits next to each other in a file are shown as one passage.

A question asked right after an answer is a follow-up: the app sends the last two answered questions and answers with it, so "and when is it due?" knows what "it" is. Ctrl-L clears them with the conversation. When search ran by keyword alone (no embeddings model, or a vector index to rebuild), the answer says so in one line, with the reason.

Verified citations show source coordinates when available, including nested attachments and cells. When the retrieved evidence cannot answer the question, search with an exact identifier, rephrase the question or ingest more evidence. A withheld draft shows the failed check and directs you to review the source. A provider failure points to the model configuration.

Use **Assessment cutoff** in `/ask` for a policy review. Enter `YYYY-MM-DD`. With the field empty, Ask uses an unambiguous ISO date from the question, else the engagement's assessment date (`/settings` → Rules), else today. Every answer ends with the date it was judged as of. The CLI equivalent is `aa ask --as-of YYYY-MM-DD`.

## Opening an engagement

The first screen lists your engagements, newest first. Choose one and type its passphrase (or let the keychain unlock it), or choose **New engagement…** to run the same steps as `aa init`. Each question explains itself under it: what the classification decides, which ISM release to pin, where the model runs. On a non-classified (NC) engagement the chat model can be a hosted provider: the app asks for your yes first (the same as `--allow-hosted`, recorded in the audit log), then where the API key is (an environment variable you name, read each time a model is called, or the OS keychain), and offers the same provider for search embeddings. If the variable is not set in the shell you started `aa` from, the app says so before the engagement is made. From there the same engagement stays open until you lock it, switch, quit, or the idle lock fires.

## Commands

Every command opens as a short form with the same choices as its flags; Tab moves between fields and Enter runs it. The palette (Ctrl-K) lists all of them with fuzzy search.

| Typing `/` | The palette, Ctrl-K |
|---|---|
| ![The list of commands](images/tui-commands.webp) | ![The command palette](images/tui-palette.webp) |

| Command | Does | Same as |
|---|---|---|
| (a question) or `/ask` | Asks from the evidence. `/ask` has an assessment cutoff field | `aa ask` |
| `/ingest` | Adds evidence from a folder or file | `aa ingest` |
| `/import` | Imports documents, settings and logs from GitHub, Vercel, AWS, Google Cloud or Azure, after you choose which (see [connectors](connectors.md)) | |
| `/connections` | Disconnects a service, or keeps an import that did not finish | |
| `/search` | Keyword and semantic search | `aa search` |
| `/reindex` | Rebuilds the search index | `aa index rebuild` |
| `/map`, `/gaps` | Proposes outcomes; runs the rules | `aa map`, `aa gaps` |
| `/review` (Ctrl-R) | The review screen: accept, edit or reject proposals (an edit or a reject needs a justification), and record a control's details with `d` | `aa review` |
| `/controls`, `/diff` | Controls in scope; changes in a newer ISM release | `aa controls list`, `aa controls diff` |
| `/scope`, `/scope-set` | Shows or changes which controls are in scope | `aa controls scope list`, `aa controls scope set` |
| `/rules`, `/rules-set` | Shows or changes rule settings | `aa rules show`, `aa rules set` |
| `/rfi`, `/rfi-add`, `/rfi-answer`, `/rfi-close` | The RFI log | `aa rfi` |
| `/remember`, `/memory`, `/recall`, `/memory-edit`, `/forget` | Engagement memory | `aa memory` |
| `/export` | Controls matrix and report drafts | `aa export` |
| `/seal`, `/seal-verify` | Seals the engagement; checks a pack | `aa seal` |
| `/audit`, `/audit-export` | Checks or exports the audit trail | `aa audit verify`, `aa audit export` |
| `/model` (Ctrl-O), `/models`, `/model-test`, `/model-defaults`, `/model-forget-key` | Choose, list and test models; forget a keychain key | `aa model` |
| `/settings` (Ctrl-S) | Models, rules, scope, your name, the idle lock | several |
| `/update` | Shows what changed in newer versions and, on a yes, locks the engagement, closes the app and installs the newest. A copy unpacked from an archive gets the link to the release instead. Set `AA_UPDATE_CHECK=1` before starting the app to be told at start when there is one | `aa update` |
| `/doctor`, `/support` | Checks the install; prepares an issue report with no client data | `aa doctor`, `aa support` |
| `/help`, `/clear`, `/lock`, `/switch`, `/destroy`, `/quit` | The app itself | |

Each command runs the same code as its `aa` command, with the same checks, the same audit records and the same refusals. The model never sets an outcome: proposals still go through the review screen.

## Choosing a model

![Choosing a model with Ctrl-O](images/tui-model.webp)

Ctrl-O opens the model dropdown. Choose the role (chat or embeddings), then the provider and its key, then the model from the list the provider gives for that role (or **Other…** to type its name). Type to filter a long list. Each entry shows its kind and, on a local server, whether it is loaded, with its context window, size and quantisation as a hint. The app only reads a local server's list: it never loads or unloads a model. Hosted providers are refused for any engagement classified OFFICIAL: Sensitive or above, exactly as `aa model set` refuses them. For a non-classified engagement the app asks first, as `--allow-hosted` would, and records the choice in the audit trail (see [providers](providers.md)). An API key is read from your OS keychain or from an environment variable you name; the app never shows or stores it anywhere else. The change is audited and the header updates at once.

## Keys

This list is the app's own help screen (press `?` on an empty input box).

![The help screen](images/tui-help.webp)

**Anywhere**

| Keys | Does |
|---|---|
| Ctrl-K | command palette: every action, fuzzy search |
| Ctrl-O | choose the chat or embeddings model |
| Ctrl-S | settings: models, rules, scope, your name |
| Ctrl-R | open the review screen |
| Ctrl-L | clear the conversation (nothing is kept) |
| ? (empty input) | this help |
| Esc | stop the work in hand, where it can stop; close a panel |
| Ctrl-D (empty input), Ctrl-C twice | lock the engagement and quit |

**Input box**

| Keys | Does |
|---|---|
| Enter | ask the model about the evidence, or run a /command |
| / | commands: type to narrow, Tab completes, ↑↓ choose |
| ↑ ↓ | earlier questions (kept in memory only) |
| PgUp PgDn | scroll the conversation; End follows the newest |
| Ctrl-A Ctrl-E, Home End | start or end of the line |
| Ctrl-W, Alt-Backspace | delete the word before the cursor |
| Ctrl-U | delete to the start of the line |
| Alt-B Alt-F, Ctrl-← Ctrl-→ | move a word back or forward |

**Lists, dropdowns and forms**

| Keys | Does |
|---|---|
| type | narrow a list (fuzzy) |
| ↑ ↓, Ctrl-P Ctrl-N, PgUp PgDn | move |
| Enter | choose, or run a form |
| Tab, Shift-Tab | next or previous form field |
| ← → or Space | change a choice or a yes/no field |

Pasting text with line breaks puts it on one line; it never sends it by itself.

## Reviewing proposals

Ctrl-R opens the review screen, the same one as `aa review`. The list is on the left and the selected
control on the right, with the quoted words highlighted in the source.

![The review screen](images/tui-review.webp)

| Keys | Does |
|---|---|
| Up/Down, j/k | move |
| PgUp/PgDn | page |
| Home/End, g/G | first or last |
| a | accept the proposal |
| e | edit: set your outcome |
| r | reject, with a reason |
| d | details: implementation, responsibility, methods, remediation |
| f, o | filter by status, or by outcome |
| [ ] | scroll the evidence |
| ? | help |
| q | quit |

[Mapping, gaps and review](analysis-and-review.md) explains the outcomes and what to look for.

## Settings

Ctrl-S opens settings: the models, the rule settings, the scope, your name and the idle lock.

![Settings](images/tui-settings.webp)

## Locking

The app locks the engagement (closes the store and drops every key, recorded as `engagement.locked`) when you quit, lock, switch, or after 15 minutes without a key (set `AA_IDLE_LOCK_MINUTES`, 1 to 1,440, before starting the app; `/settings` → Idle lock shows the delay). Work already running finishes first. After a lock the unlock screen asks for the passphrase again.
