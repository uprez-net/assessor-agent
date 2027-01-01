# Security notes for assessors

These notes are for the people who install and use Assessor Agent (`aa`). They say what `aa`
does to keep an engagement's data safe and what it leaves to you. The reasoning and the details
are in the [threat model](threat-model.md).

`aa` is not certified or accredited by ASD or anyone else. Using it does not by itself meet any
ISM control for you or your firm. Your firm decides whether and how to use it, and whether your
client agrees; [`ai-usage-policy-template.md`](ai-usage-policy-template.md) is a starting point
for that.

## What `aa` does for you

- **Everything from the client's evidence is encrypted on disk**: the copies of the files, the
  text taken from them, their names and paths, their hashes, the search index, the vectors, your
  notes and decisions, and the audit log's contents. There is no setting that turns this off.
- **Each engagement has its own key**, unlocked by the OS keychain, your passphrase, or the
  recovery code. Nothing is shared between engagements.
- **Nothing from an engagement is sent anywhere** except the text chunks a command sends to the
  model server you configured. If you connect a client's service (GitHub, Vercel, AWS, Google Cloud
  or Azure) and start an import, `aa` sends that service its key, the names of what to read and the
  time range, and nothing else about the engagement. `aa` has no telemetry and no crash upload. It
  asks the project's GitHub releases for a newer version only when you run `aa update` (or press
  **Check for updates**), or at start if you turn that on. That request holds nothing about an
  engagement, your version or your computer, but GitHub sees your network address and which file is
  fetched, as it does for any visitor. An update is installed only if the project's signature on it
  verifies.
- **Evidence files are opened in a separate, limited process** with no network access and hard
  limits on time, memory and size, so a malicious or broken file cannot take over `aa`.
- **Every action is recorded** in a tamper-evident audit log that you can check at any time with
  `aa audit verify`, without unlocking the engagement.
- **The model only proposes.** Its output is checked against the evidence it cites, and no
  outcome exists until you accept or edit it.

## What you need to do

### Before the first engagement

1. **Check the bundle's signature and checksums** as [`offline-install.md`](offline-install.md)
   says, on the connected machine and again on the offline one, then run
   `aa doctor --offline`.
2. **Use full-disk encryption** (BitLocker, FileVault, LUKS) on the machine that holds the data
   root. `aa` encrypts its own files, but the operating system can still write memory to swap or
   hibernation files.
3. **Lock your screen when you step away.** On a machine with an OS keychain, anyone who can use
   your logged-in session can unlock your engagements without the passphrase.
4. **Keep the data root on a local disk you control**, under your own profile (the default). Do
   not put it on a network share or a folder another person can read. On Windows, `aa` relies on
   your profile's permissions and does not yet refuse network shares.

### At `aa init`

5. **Choose a strong passphrase** of at least 12 characters (longer is better). It is the wrap
   that always works, even when the keychain does not.
6. **Write down the recovery code and keep it offline**, apart from the device. It is shown only
   once. With `--json` it is in the JSON output, so do not run `aa init --json` where output is
   logged.
7. **Record the audit key** (and its fingerprint) that `aa init` prints, somewhere other than this
   machine. `aa audit verify` checks against the copy pinned in the keychain; with no keychain
   (headless Linux), pass it with `--public-key`. Without a trusted copy, `verify` can only say
   the log is consistent, not who signed it.
8. **Set the classification honestly.** It decides whether a hosted model is allowed at all.

### While you work

9. **Work in one place at a time.** Only one `aa` process can have an engagement open to change it.
   A second one is refused with "The engagement is open in another aa process" until the first locks.
10. **Treat evidence as hostile.** Do not open client files with other tools on the same machine
    unless you have to; `aa` parses them in its sandbox, other programs may not.
11. **Review every proposal.** Read the cited text, not just the summary. A proposal that rests on
    text which reads like instructions to an AI is flagged by the guards, but no screen catches
    everything.
12. **On a headless server**, prefer typing the passphrase. If you use `AA_PASSPHRASE_FILE`, the
    file must be yours with mode 0600; remove it when you are done.

### Files you write out

13. **Anything written with `--out` is plaintext**, where you chose to put it, with mode 0600
    and never over an existing file. It is outside `aa`'s protection from then on: handle it
    like any other client document. The audit log records that it was written (format and count,
    not the path).

### Model servers

14. **The default is a model server on this machine or your LAN.** Plain http to a LAN server
    needs `--insecure-lan` at `aa init` and is recorded; use TLS where you can. `aa` refuses a
    local endpoint while a proxy variable (`HTTP_PROXY` and so on) would route it, so unset them
    or add the address to `NO_PROXY`.
15. **Hosted models (OpenAI, Anthropic, Gemini, OpenRouter and others) are for non-classified
    (NC) engagements only, and only if you opt in.** `aa` refuses them for OS, P, S and TS
    engagements with exit code 2, whatever options you give. With `--allow-hosted` on an NC
    engagement, the chunks a command selects leave your network and the provider's own terms
    apply; check them, and your client's agreement, first. Keep API keys in the OS keychain or an
    environment variable, never on the command line ([`providers.md`](providers.md)).

### Connectors (GitHub, Vercel, AWS, Google Cloud and Azure)

- **Collecting from GitHub or a cloud provider brings client data over the network to this
  computer.** Before you connect one, get the client's written agreement, and make sure this
  computer and its network are authorised for the system's classification. `aa` asks you to confirm
  that and records your answer; it cannot check it. If they are not authorised, have the client run
  the export and hand you the files.
- **Use a key made for this assessment, read-only, limited to the systems in scope and set to
  expire.** [`connectors.md`](connectors.md#importing-from-a-cloud-provider) says which to ask for. `aa`
  makes only reads, but it cannot see what else most keys may do. Disconnect it when you finish, and
  ask the client to revoke it. Vercel tokens cannot be read-only: use one made by a member with a
  Viewer role, limited to the team in scope.
- **Turn on Vercel runtime logs only when you need them, and only if the client agrees.** They are
  what the applications wrote, so they can hold personal data even though visitors' addresses are not
  asked for and secrets are masked by pattern. Choose the shortest time range that covers the control.
- **An import shows what the provider said at that time, with the fields it names.** It is not proof
  that a control works, and its record says what was not read.

### Reporting a problem

16. **Crash reports and `aa support` output hold no client data by design**, and `aa` never
    sends them. Read them before you share them, as [`pilot-support.md`](pilot-support.md)
    says. Report anything that could expose client data privately, as
    [`SECURITY.md`](../SECURITY.md) says, never in a public issue.

### Ending an engagement

17. **`aa destroy` erases the engagement's keys and files** and keeps a small signed record that
    it did. It needs the passphrase or the recovery code. It cannot reach copies made earlier:
    backups, snapshots, sync folders and files you wrote with `--out`. With the passphrase or the
    recovery code, an old copy can still be opened, so remove those copies too and destroy the
    recovery code once you no longer need it.

## Limits to know about

- `aa` does not protect against malware already running as your user while an engagement is
  unlocked, or against a compromised operating system.
- Someone with a copy of the data folder cannot read the evidence, but can see how many files and
  audit entries there are, their approximate sizes, when files changed, the engagement's
  classification and ISM version, and how often each (blinded) search term occurs.
- Someone who can write the data folder and has an older copy of it can put the whole older copy
  back. To catch that, keep the `record` line that `aa audit verify` prints somewhere outside the data
  folder, and give it to the next check with `--expect-head <entries>:<hash>`. Without it, an older copy
  that is whole still verifies.
- Each `aa` command unlocks the engagement and locks it again when it ends. The review screen, the
  terminal app and the desktop app also lock after 15 minutes without use (`AA_IDLE_LOCK_MINUTES`, or
  Settings in the desktop app, changes it). Your decisions are kept.
- `aa doctor` checks the keychain, SQLite, that nothing in the data folder is open to other
  users, and, with `--engagement`, that the model server answers and its TLS certificate is
  valid. Run it after an install or a move, and fix any `failed` line before you start.
- `aa seal` writes a signed pack of an engagement (evidence hashes, the audit trail and the
  exports) that anyone with the audit public key can check offline with `aa seal verify`. The
  pack, like anything written with `--out`, is in clear: keep it as you would the evidence.
