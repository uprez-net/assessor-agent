# What Assessor Agent does

Assessor Agent (`aa`) is a local-first assistant for IRAP assessors. You give it the documents an
assessed organisation hands over. It encrypts them, makes them searchable, lines them up against the
controls in the Australian Government's Information Security Manual (ISM), finds what is missing and
drafts the controls matrix and the report. You read its evidence and decide every outcome.

It runs on your computer. There is no account, no server of ours and no telemetry.

![The home screen with one engagement open](images/home-open.webp)

## Who it is for

- **IRAP assessors** working through hundreds of controls and a large, uneven pile of evidence.
- **Assessment firms** that need an audit trail and control over where client data goes.
- **Security teams preparing for an assessment** who want to see their own gaps first.

It does not replace an assessor. It is not certified, accredited or endorsed by the Australian
Signals Directorate (ASD), and using it does not by itself meet any ISM control.

## How an assessment flows through it

| Step | What you do | What `aa` does |
|---|---|---|
| 1. Create | Name the engagement, set its classification, pick an ISM release | Makes an encrypted store with its own key, and pins the release so the controls never change under you |
| 2. Collect | Add files, folders and ZIP archives, or import from a client's service | Copies, hashes, encrypts, reads and indexes each one. The originals are only read |
| 3. Map | Run Map for some or all controls | Finds the passages that bear on each control and proposes an outcome, quoting them |
| 4. Find gaps | Run Gaps | Fixed rules list what is missing, out of date or inconsistent, and draft requests to the client |
| 5. Ask | Put questions in your own words | Answers in parts, each with the exact passage it rests on |
| 6. Review | Accept, edit or reject each proposal | Records your decision, your reason and your name |
| 7. Chase | Send requests, record the answers | Keeps the numbered request log and the chase list |
| 8. Export | Choose the assessment degree | Writes the controls matrix (XLSX) and report drafts (Word and Markdown) |
| 9. Seal | Name a folder for the pack | Signs the evidence hashes, audit trail and exports so a later change shows |

[Getting started](getting-started.md) walks through the first few steps, and the
[desktop guide](desktop.md#an-assessment-step-by-step) covers all nine with pictures.

## Three ways to use it, one engine

- **The desktop app**: a window with a screen for each part of the work. See [the desktop app](desktop.md).
- **The terminal app**: `aa` on its own opens a full-screen app you can drive from the keyboard. See
  [the terminal app](tui.md).
- **Single commands**: `aa map`, `aa export` and the rest, with `--json` for scripts. See the
  [command reference](cli.md).

All three run the same code, so the audit records, the refusals and the results are the same. You can
start an engagement in one and carry on in another.

| The desktop app | The terminal app |
|---|---|
| ![An answer with its quotes in the desktop app](images/ask-answer.webp) | ![The same answer in the terminal app](images/tui-answer.webp) |

## What makes an answer trustworthy

- **Every quote is checked.** When the model quotes the evidence, `aa` looks for those exact words in
  the source. If they are not there, that part of the answer is left out and you are told.
- **The model only proposes.** It has read-only tools and no way to set an outcome. Only your action
  on the review screen creates one.
- **Rules come before the model.** The evidence register, coverage, currency, cross-references and
  matrix checks are plain code. They work with no model at all, and give the same result every time.
- **Missing evidence is said, not guessed.** An answer lists what the evidence does not show.

![A proposed outcome with the quoted words highlighted in the source](images/review-proposal.webp)

## Where your data goes

Everything `aa` keeps about an engagement is encrypted on disk, and there is no setting that turns
that off. These are the only things it ever contacts:

| What | When | What is sent |
|---|---|---|
| The model server you choose | When you ask, map, find gaps with the model, search by meaning or add evidence | The text a task needs. By default the server is on your own computer or network |
| A hosted AI provider | Only on a non-classified (NC) engagement, and only after you agree | The same text. `aa` refuses this for OFFICIAL: Sensitive and above |
| A client's service, through a [connector](connectors.md) | Only when you start an import | Its key, what to read and the time range. Nothing about the engagement |
| The project's GitHub releases | Only when you check for updates, or turn on the check at start | Nothing about you, your version or your work |

The [security notes](security-notes.md) say what this protects and what it leaves to you, and the
[threat model](threat-model.md) has the detail.

## What you need

- **A computer** with 64-bit Windows, macOS or Linux, on Intel/AMD or ARM. The desktop app is built for
  Windows x64, macOS and glibc Linux x64.
- **A model server** for questions, mapping and search by meaning, such as llama.cpp, Ollama or vLLM.
  `aa` does not include one. [Setting up a model server](model-setup.md) says how, and what size of
  model suits which machine. Without one you still have ingest, keyword search, the gap rules, review,
  exports and seals.
- **Nothing else.** One program: no Docker, database, Python or background service.

## Where it stands

Assessor Agent is in early releases (0.x) and changes often. These are known limits worth knowing
before you rely on it:

- **The installers are not code-signed yet**, so Windows and macOS warn about them. The release's
  checksums are signed, and [Choosing an installer](install.md#1-check-the-file) shows how to check them.
- **No local model is recommended yet.** The model setups tried so far missed the project's accuracy
  targets on the synthetic test evidence, so treat every proposal as a draft to check.
  `aa model defaults` prints the current state.
- **The security owner's sign-off is open.** The [sign-off checklist](security-signoff.md) shows what is left.
- **Report drafts are drafts.** You finish the report yourself.
