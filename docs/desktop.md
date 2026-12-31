# The desktop app

The Assessor Agent desktop app is a window around the same `aa` engine that the terminal uses.
Every screen calls the same code as its `aa` command, so the audit records, the hosted-provider
rule and the review-only outcomes are the same in both. The app holds no keys and does no
assessment work itself: it starts `aa` as a child process and talks to it over that process's
standard input and output (decision 0010).

It is optional. A CLI-only install stays as it is, and everything the app does can still be done
with `aa` commands or `aa tui`.

This guide has two parts. [An assessment, step by step](#an-assessment-step-by-step) follows one
assessment from install to a sealed pack. After it comes the reference: each screen, the
shortcuts, where data lives and what is never stored. The app has a short version of the steps
that works offline: **System**, Help, **An assessment, step by step**.

## An assessment, step by step

Each step says what to do, what you should see, and what to do if you don't. To practise, use the
project's synthetic evidence: made-up documents of a made-up organisation, never a client's.
Download the project's [ZIP archive](https://github.com/uprez-net/assessor-agent/archive/refs/heads/main.zip)
on a connected machine, unpack it, and use the folder `packages/eval/fixtures/pack/policies` in it.

You need a model server on this computer or your network, such as llama.cpp's `llama-server` or
Ollama, with a chat model and an embeddings model. [model-setup.md](model-setup.md) sets one up,
also offline. Install the app first, as [Install](#install) below says.

### 1. Set up this computer

**Do this.** Open the app. The first launch shows setup; later it is under **Settings**, **Run
setup again**. Choose **Start setup**, then answer each page and choose **Continue**: where the
model server runs, its address (the usual one is filled in), the chat model and the embeddings
model.

**You should see** a summary with each check marked **Passed**, and **Create your first
engagement**.

**If not,** the page says what to do next.

- The model server does not answer: start it, check its address and port, then choose **Check
  again**.
- The list of models is empty: the server has no model loaded. Load one, or type its name.
- The OS keychain needs attention: you can go on, and type the passphrase each time you open an
  engagement.

### 2. Create an engagement

**Do this.** Choose **Create your first engagement**, or **New engagement** on Home. Fill in:

- **Engagement name (kept encrypted)**: for practice, any name.
- **System classification**: the system's own. For practice, non-classified (NC).
- **ISM release**: the newest is chosen. The engagement stays on it, whatever is released later.
- **Chat provider** and, for a local one, **Local model server address**.
- **Passphrase**, twice. Nobody can recover it for you.

Leave **Make a recovery key** ticked. Choose **Create the engagement** and answer what the engine
asks next, such as which model to use. Write down the recovery code and keep it offline: it is
shown once. Tick **I have stored the recovery code**, then **Continue**.

**You should see** the engagement's name and classification at the top of the window.

**If not,** the field that needs a change says so. Hosted providers are offered only for NC. If
you closed the app before it opened, the engagement is listed on Home: open it with its passphrase.

### 3. Add the evidence

**Do this.** Go to **Evidence**. Drop files, folders or ZIP archives on the page, or choose **Add
files…** or **Add folders…**. If the client uses GitHub, Vercel, AWS, Google Cloud or Azure, choose
it under **Import from** ([GitHub](#importing-from-github),
[the others](#importing-from-a-cloud-provider)). For practice, add the `policies` folder. Give the
**Classification of this evidence** and who it was **Supplied by** if you know, then choose **Add
the evidence**. You can use other screens while it runs.

**You should see** "Added 1 of 1 path." and the files in the evidence library, the new ones
marked. Open a row to read the pieces the app will quote from.

**If not:**

- A path is flagged: it does not exist, or this account cannot read it.
- The **Needs a look** column says why a file gave no text, such as a scan OCR could not read.
  Ask for a readable copy, or add it in another format.
- You pressed **Stop**: what was done is kept. Add the same path again for the rest.

### 4. Map the controls and find the gaps

**Do this.** Go to **Analysis**. On **Map**, type a few **Controls** first, so you see how your
model does before a long run: for practice, `ISM-0580`, which the synthetic logging policy meets.
Leave it empty later for every control in scope, which can take hours on a small machine. When it
ends, open **Gaps** and run it.

Mapping, gaps and adding evidence run one at a time. You can read, ask, review and raise requests
meanwhile: the strip at the foot of the window shows the work in hand, and a notice says when it
ends.

**You should see** a proposed outcome for each control with the quotes it rests on. Gaps then
lists what is missing, out of date or inconsistent, and drafts requests to the client.

**If not:**

- The model does not answer: go to **Models** and choose **Test**.
- A control is marked "needs assessor": the evidence did not settle it, or a quote failed its
  check. That is a result, and you decide it in Review.
- A rule was skipped: it needs a setting. Give it under **Settings**, **Change rule settings**.
- There is no model at hand: turn on **Rules only, with no model** in Gaps.

### 5. Ask about the evidence

**Do this.** Go to **Ask** and type a question, such as "How long are event logs kept?". Give an
**Assessment cutoff (optional)** if the answer depends on a date.

**You should see** an answer in parts, each with the exact passage it quotes and where that is.

**If not,** the app says what the evidence does not show instead of guessing. Try **Search** with
an exact word, name or number, ask in other words, or add the missing document. A part whose quote
fails its check is left out, and the answer says so.

### 6. Review every proposal

**Do this.** Go to **Review** and choose **Open the review queue**. The first time, it asks for
your name, which is recorded with each decision. For each control, read the evidence, then choose
**Accept**, **Edit** or **Reject**. An edit or a reject needs your justification. **Details**
records how the control is implemented, who is responsible, how you assessed it and what is left
to fix.

**You should see** each control marked with your decision. The model only proposes: nothing is an
outcome until you decide it.

**If not:**

- "Nothing to accept": there is no proposed outcome. Choose **Edit** and set one yourself.
- "A newer proposal for this control was made since": **Close review**, open it again and read the
  new one.

### 7. Send requests to the client

**Do this.** Go to **RFIs**. Under **Raise**, write a request and the controls it resolves, or turn
on **From the gaps: raise every drafted request not raised yet**. The app sends nothing: copy the
text to the client yourself. Record what they say under **Answer**, then **Close** the request.

**You should see** each request in the **Log** with its number, from RFI-001, and those still open.

**If not,** and there is nothing to raise from the gaps, run Gaps first. When the client sends more
documents, add them as evidence and map those controls again.

### 8. Export the report

**Do this.** Go to **Outputs**, **Export**. Choose the **Assessment degree**, and under **Also
write in clear to** name a new folder. These files are not encrypted: keep them as the
classification requires.

**You should see** the controls matrix (XLSX) and the report drafts (DOCX and Markdown).
**Reveal in folder** opens them. They are drafts: read and finish the report yourself.

**If not:**

- Some controls are undecided: decide them in Review, or turn on **Export the decided controls
  though some are undecided**. For practice, turn it on.
- The folder is refused: it must be new, inside a folder that exists.

### 9. Seal, check and lock

**Do this.** Under **Seal**, name a **New folder for the pack**. The pack holds the evidence hashes,
the audit trail and the exports. It is signed, so a change to it shows, but it is **not
encrypted**: keep it and send it as the classification requires. Then open **Check a pack** and give
it that folder. When you finish, choose **Lock** at the top of the window.

**You should see** the pack reported as "intact" and, after the lock, "No engagement open".

**If not:**

- "Consistent, but NOT verified": everything in the pack matches, but there was no trusted key to
  say who signed it. This is expected on a computer whose keychain does not hold the engagement's
  key, such as the client's. Compare the key's fingerprint with the one Seal showed, sent to the
  other person by another route, or fill in **Audit public key** if you have it.
- "TAMPERED": do not hand the pack over. Seal again to another new folder. If it fails again, go to
  **System** and choose **Prepare an issue report**, which holds no client data.

To clear a practice engagement away, open it, choose **Destroy…** on Home and type its name. This
cannot be undone: nobody can read its data again.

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
| Evidence | Import documents, settings and logs from a connected service (GitHub, Vercel, AWS, Google Cloud, Azure); add files, folders or ZIP archives by dropping them, choosing them, or typing or pasting their paths (one per line), with the parse workers and model requests at once; the evidence library, each item's pieces, index rebuild | `aa ingest`, `aa index rebuild` |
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

## Importing from GitHub

Reads documents straight from a client's private or public repository, so nobody has to download and
send them. It takes documents (README, SECURITY, architecture, decision records, runbooks and
policies), and can make one **security profile of the code**. The code itself is not kept.

**Before you start:** get the client's written agreement, and make sure this computer and its network
are authorised for the engagement's classification. The app asks you to confirm that each time and
records your answer.

1. **Get a key.** On GitHub, open Settings, Developer settings, Personal access tokens, and make a
   fine-grained token. Choose only the repositories in scope, give **Contents** read-only access and
   set an expiry date. A classic token that can also change things is refused.
2. **Connect.** On **Evidence**, choose **GitHub** under **Import from**, agree, then paste the key. It
   is kept in this computer's keychain. You do this once for each engagement.
3. **Pick the repository** from the list, or type it as `owner/name`.
4. **Check the list of documents.** Each folder has a switch with the name of every file under it;
   switch off what you do not need, and type the path of any other document you want. Source code,
   settings files and archives are refused there.
5. **Keep or switch off the security profile of the code.** It reads up to 200 files of code and
   settings, and quotes the lines that show how the system signs people in, encrypts, logs, is built
   and is run, each with its file and line number. Fixed rules make it, not the model. A quoted line
   shows what is in the code, not that a control works.
6. Choose **Import**. One import takes up to 200 documents.

**You should see** "Imported from GitHub" with the commit, and the documents in the evidence library
with a collection record that says what was asked for and what was left out. Importing again later
takes only what has changed.

**If not:**

- **The key did not work.** It may be expired, or not cover that repository. The app offers to connect
  again with a new one.
- **A document is marked `holds_secret`.** It is a Word, PDF or similar file with a password or key in
  it, so it was left out. Ask the client for a clean copy. In plain text files the secret is masked
  instead, and the result says how many were.
- **A document is marked `not_checked` or `in_git_lfs`.** Not all of its text could be read, such as a
  scan, or the repository holds only a pointer to it. Ask for the file, look at it yourself, then add
  it as a file.
- **The import did not finish.** What was read is kept and marked partial under **Needs a look**.
  Import again for the rest, or keep it as it is under **Connections**.

When you finish the assessment, choose **Connections**, then **Disconnect GitHub**, and ask the client
to revoke the key: removing it from this computer does not.

## Importing from a cloud provider

Reads settings and logs straight from the client's Vercel, AWS, Google Cloud or Azure account, so
nobody has to take screenshots. It only reads: nothing is changed there. Get the client's agreement
and check this computer and network first, as for GitHub.

1. **Get a key** made for this assessment, from the table below. Give it an expiry date if you can.
2. **Connect.** On **Evidence**, choose the provider under **Import from**, agree, then paste the key.
   It is kept in this computer's keychain. You do this once for each engagement.
3. **Pick what the import is about:** a team or project, a Region, or a subscription.
4. **Check what will be read.** There is a switch for each category, with the name of every document
   under it, and the form says what is not read. Vercel's runtime logs have a switch of their own,
   off until you turn it on, because they can hold personal data. Choose how far back the logs go:
   7 days, 30 days or 12 weeks. Then choose **Import**.

| Provider | Key to ask the client for | What you paste |
|---|---|---|
| Vercel | A token whose scope is the client's team, not the full account, made by a member with the **Viewer** role. Vercel has no read-only tokens | The token |
| AWS | An IAM user or role with only the policy **SecurityAudit**. A root user's key is refused | `ID:SECRET`, or `ID:SECRET:SESSION` for a temporary key |
| Google Cloud | A service account with only **Viewer**, **Security Reviewer** and **Private Logs Viewer** on the project | Its whole JSON key file |
| Azure | An app registration with only **Reader** and **Security Reader** on the subscription | `TENANT:CLIENT:SECRET` |

If a key may not read something, the import leaves that document out, says so in the collection record
and goes on. Two cases to know:

- **AWS Regions.** A key that may not list the account's Regions is shown all of them, marked "may not
  be switched on". Nothing can be read from one that is not.
- **Azure policy results.** If the collection record says the key had no access to
  `configuration/policy-results.txt`, ask the client for an export of Policy compliance instead of a
  wider role.

What each category brings:

| | Vercel | AWS | Google Cloud | Azure |
|---|---|---|---|---|
| **Who has access** | Members, invitations, access groups | Users, MFA, key age, policies, roles, password policy | Project roles, service accounts and their keys, custom roles | Role assignments, roles |
| **Logs and log settings** | Activity log, log drain settings; runtime logs on their own switch, from up to 30 days back | CloudTrail changes and sign-ins, trails, log groups | Admin and data access audit logs, times of application errors, log buckets, sinks | Activity log, where it is sent, log workspaces |
| **Network** | Firewall, domains, webhooks | Security groups, networks, flow logs | Firewall rules, networks, subnets | Security groups and rules, public addresses |
| **Data stores and backups** | None | S3 buckets, RDS, disks, KMS keys, secret names, backups | Storage buckets, Cloud SQL, disks, KMS keys | Storage accounts, SQL servers, key vaults |
| **Applications and machines** | Deployments | EC2, Lambda | Virtual machines, Cloud Run, Kubernetes | Virtual machines, web apps |
| **Settings and checks** | Team, projects, names of environment variables | Config, GuardDuty, Security Hub | Services switched on | Resources, policies, Defender for Cloud |

Each becomes one text document with a line for each item. Values of secrets, passwords and
environment variables are never kept, and an address that logs or webhooks go to is cut to its host.

**You should see** "Imported from" with the provider's name, and the documents in the evidence library
with a collection record that says what was asked for, what was left out and what was not read at all.
Settings that have not changed are not stored twice.

**If not:**

- **A document is marked `no_access`.** The key may not read it, or the client does not use that
  service. If it is in scope, ask for read access and import again.
- **A document is marked `rate_limited`.** The provider kept asking `aa` to slow down. Import again
  later; the other documents are already in.
- **A Region is missing from the AWS list.** Only Regions the account has switched on are offered.
- **The key is too long for the Windows keychain.** This can happen with a temporary AWS key. Put it
  in an environment variable and give the variable's name instead.
- **A document says "cut off here".** It holds the first 5,000 lines. For a log, choose fewer days.
- **AWS shows no changes to users or roles.** AWS logs those in N. Virginia (us-east-1): import that
  Region too, with only **Logs** on.
- **Azure shows no users or sign-ins.** Microsoft Entra ID is not read. Ask the client to export them.
- For a key that does not work, or an import that did not finish, see [GitHub](#importing-from-github).

When you finish, disconnect it under **Connections** and ask the client to revoke the key.

## Working while a job runs

Adding or importing evidence, mapping, finding gaps and rebuilding the search index can take a long time, so
they run in the background, one at a time. The strip at the foot of the window has a row for each
job in hand, with its stage, its progress and **Stop** when it can stop. Stop keeps what is done.

Meanwhile you can read, search, ask, review, and add notes and requests. A button is off only when
what runs is in its way, and says what that is. Exports, sealing, rule settings and a change of
model can start only when nothing else runs. When a background job ends while you are on another screen, a notice
says so, and its result waits on its own screen until the engagement locks.

A lock you ask for while a job runs takes effect as soon as that job ends. To lock sooner, press
**Stop**.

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
