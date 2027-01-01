# Threat model

2026-12-17 · P6-T5 (#57), updated for P6-T3 (#55), A1-T5 (#69) and P6-T4 (#56)

This document says what Assessor Agent (`aa`) protects, from whom, how, and what it does not
protect. It is written for the security owner, the IRAP adviser and reviewers, and describes the
code on `staging` as of this date. Each control names the package or file that implements it, so
a reviewer can check the claim. Work still open is named with its issue where it comes up.

The user-facing summary is [`security-notes.md`](security-notes.md). The contract that the code
implements is the "Data security and encryption specification" in
[`BUILD-SPEC.md`](BUILD-SPEC.md), with Amendments A1 and A2.

**Status.** This threat model has not been reviewed by the security owner or the IRAP adviser yet.
Both roles are held by @nabeel-w (`.github/CODEOWNERS`).
`aa` is not certified, accredited or assessed by ASD or anyone else, and nothing here claims that
it meets any ISM control. It describes design intent and the checks that test it.

## 1. What is protected

| Asset | Where it lives | Why it matters |
|---|---|---|
| Client evidence and everything derived from it: copies, extracted text, original file names and paths, file hashes, chunks, search tokens, vectors, memory items, proposals, decisions, RFIs, audit payloads | The engagement folder under the data root | Confidential to the assessed organisation; may be OFFICIAL: Sensitive or classified |
| Keys and secrets: the data key (DK) and its subkeys, the keychain KEK, the passphrase, the recovery code, the audit signing key, model API keys | Memory while unlocked; wrapped in `engagement.toml`; the OS keychain; with the assessor | Whoever holds them can read or forge the above |
| The integrity of the record: the audit trail and the sealed pack from `aa seal` | `db.sqlite` (`audit_log` table), `audit/seal.json`, the pack's signed `manifest.json` | The assessor must be able to show what was done and that it was not changed afterwards |
| The assessor's judgement | Decisions in the store | The model only proposes; a human sets every outcome (principle P4) |

## 2. Trust boundaries

```text
            assessor (terminal)
                   │
   ┌───────────────▼────────────────────────────────┐
   │ aa process (one command = one session)          │      model server
   │  apps/cli ── packages/* ── packages/llm ────────┼──►  (loopback / LAN by default;
   │      │                         ▲ only network   │       hosted provider only by A1 opt-in)
   │      │ bytes over stdin/stdout │ code           │
   │  ┌───▼──────────────┐          │                │
   │  │ aa __parse child │ no network, empty env,    │
   │  │ (packages/parse) │ killed on timeout / RSS   │
   │  └──────────────────┘                           │
   └───────┬──────────────────────────────┬──────────┘
           │ encrypted only               │ wrapped KEK, pinned audit key, API keys
     data root on disk                OS keychain
     (engagements/, destroyed/, crash-reports/)
```

- **Evidence is untrusted** from the moment it is read (PRD SR-15). It is parsed only in the
  child process, and its text reaches a model only as quoted data.
- **The model endpoint is semi-trusted.** It sees the chunks a command selects, never whole files,
  and nothing it returns can write to the store or set an outcome.
- **The data root is untrusted storage.** Anyone who copies it (a thief, a backup or sync tool,
  another local user) must get nothing readable, and anyone who edits it must be detected where
  the design says so (section 5.3).
- **The running `aa` process and the user account it runs as are trusted** while an engagement is
  unlocked. See section 7.
- **The desktop app (decision 0010, Amendment A4) adds two boundaries.** Its webview is the least
  trusted part of the app: it holds no key and no engagement data beyond what is on screen, loads
  only bundled assets under a strict CSP, and its capabilities allow only the sidecar, file and
  folder dialogs and reveal in folder. It reaches the engine only through the Tauri shell, which
  passes JSON lines to the `aa __gui` sidecar over the child's stdio: no port is opened, so no other
  local process can reach an unlocked engagement through the app. The sidecar holds the keys and
  runs the CLI's own code; a secret typed in the app crosses the channel once and is never echoed.
  The full desktop section is 5.12 (P14-T17).

## 3. Adversaries and threats in scope

| # | Threat | Main controls | Section |
|---|---|---|---|
| T1 | A lost or stolen laptop or disk | All client-derived data encrypted at rest; keys wrapped; no plaintext mode | 5.1, 5.2 |
| T2 | Another local user or process reading the data root | Encryption; folders 0700 and files 0600 on Linux and macOS | 5.2 |
| T3 | Backups, sync tools or snapshots copying the data root | Encryption; nothing readable without a key | 5.1, 5.2 |
| T4 | A malicious evidence file attacking a parser (exploits, zip bombs, huge images) | Parse sandbox: separate process, no network, hard limits, timeout, memory watchdog | 5.4 |
| T5 | Prompt injection planted in evidence | Evidence quoted as data; read-only tools; guards; injection screening | 5.7 |
| T6 | The model endpoint seeing more than it needs, or traffic going elsewhere | One allowed endpoint; chunk minimisation; every call audited by size and chunk ids | 5.5, 5.6 |
| T7 | Leakage through logs, crash output, temp files or the terminal | Allow-list redaction; crash reports built from closed sets; encrypted temp files | 5.2, 5.9 |
| T8 | Someone with write access to the data root editing or deleting the record | Hash-chained, Ed25519-signed audit log; public key pinned outside the folder | 5.3 |
| T9 | A tampered or substituted release binary | Signed checksums; reproducible builds; SBOM; bundle check in `aa doctor` | 5.8 |
| T10 | Classified material sent to a hosted AI service | Hosted providers refused for OS, P, S and TS engagements (exit 2), checked before every call | 5.6 |
| T11 | A connector's key leaking, or reaching further than reading | Keychain only; removed on disconnect and destroy; a fixed table of read calls; over-wide keys refused where they can be told | 5.13 |
| T12 | A connector collecting more than was agreed, or traffic going elsewhere | Off until an audited consent; a person starts each collection after a preview; named hosts and calls only; time and size caps; a record of each collection | 5.13 |
| T13 | Secrets or hostile content arriving in what a connector collects | Secrets masked, or the document left out, before storage; the same sandbox, screening and quoting as any evidence | 5.4, 5.7, 5.13 |

## 4. Out of scope

- **Malware or an attacker already running as the assessor's own user while an engagement is
  unlocked.** It can read process memory, the keychain (which releases the KEK to that user) and
  the terminal. This is stated in [`SECURITY.md`](../SECURITY.md) too.
- **A compromised operating system, firmware or hardware**, including a hostile administrator of
  the machine.
- **A compromised model server.** `aa` limits what it is sent and treats what it returns as
  untrusted, but cannot stop a server the assessor chose from keeping what it is sent.
- **Copies the assessor makes in clear**: files written with `--out`, screenshots, notes, or
  evidence left in its original folder. `aa` encrypts its own copy; the source folder is the
  assessor's.
- **Side channels** (timing, power, swap and hibernation files written by the operating system).
  Full-disk encryption is the mitigation the user notes ask for.

## 5. Controls by area

### 5.1 Crypto and the key hierarchy (`packages/crypto`)

Only `packages/crypto` uses Web Crypto, `node:crypto` or `Bun.secrets`; `bun run check`
(`check:location`) fails on any other use.

| Key | What the code does | Where |
|---|---|---|
| Data key (DK) | 256 random bits per engagement. Imported as a non-extractable HKDF key at unlock, after which its bytes are zeroised; dropped when the session locks | `engagement-keys.ts`, `engagement-session.ts` |
| Subkeys | HKDF-SHA256 from DK with no salt and a distinct `info` label: `row/<table>`, `file/<blob-id>`, `index/tokens`, `index/vectors`, `audit/signing`. All non-extractable | `kdf.ts`, `file-key.ts`, `blind.ts` |
| KEK | 256 random bits, stored in the OS keychain under service `com.assessor-agent` with `persist: "local"` (never roams). Wraps DK with AES-256-GCM. An existing KEK is never replaced | `keychain.ts`, `engagement-keys.ts` |
| Passphrase key | Argon2id, m = 64 MiB, t = 3, p = 1, 16-byte salt. Stored parameters below this floor, or above a ceiling (256 MiB, t = 8), are refused, so an edited `engagement.toml` can neither weaken the wrap nor exhaust the machine. A new passphrase must have at least 12 characters. The passphrase wrap is mandatory | `argon2.ts`, `packages/core/src/kdf-params.ts` |
| Recovery key | 256 random bits, shown once at `aa init` as 17 groups of hex with a 2-byte checksum; a third wrap of DK. On by default | `recovery-code.ts` |
| Audit signing key | Ed25519; its seed is sealed under `audit/signing` and kept in `engagement.toml` | `audit-key.ts`, `sign.ts` |

Formats:

- **Columns**: AES-256-GCM, a random 96-bit nonce per seal, associated data
  `aa1|<table>|<column>|<row-id>|<schema-version>`, so a value cannot be moved to another row,
  column or schema version. Stored as version byte, nonce, ciphertext and tag (`aead.ts`, `ad.ts`).
- **Key wraps**: AES-256-GCM with associated data that names the engagement id, the wrap's slot
  (keychain, passphrase or recovery) and its format version, under a tag no column's associated
  data can take (`key-wrap.ts`, `ad.ts`).
- **Files**: chunked AEAD in the STREAM construction: 64 KiB chunks, a 7-byte random prefix per
  file, a 4-byte counter and a last-chunk flag in each nonce, and a per-blob key. Truncation,
  reordering, appending and swapping chunks between files all fail to decrypt (`stream.ts`).
- **Search tokens**: `base32(HMAC-SHA256(index key, normalised token))`, first 13 characters
  (`blind.ts`).
- **Vectors**: int8 shards of 4,096 and their 1-bit sign codes are both sealed on disk
  (`vector-shard.ts`, `vector-seal.ts`).

Unlock tries the keychain first and falls back to the passphrase; `--recovery` uses the recovery
code. On headless Linux there is no keychain, so the KEK wrap is skipped and the passphrase is
needed each time, or read from `AA_PASSPHRASE_FILE`, which must be a regular file owned by the
user with mode 0600; `aa` prints a warning when it is used (`apps/cli/src/engagement/secrets.ts`).

Limits of this design:

- Zeroising key buffers is best effort (`zeroise.ts`): JavaScript strings, including the
  passphrase, the recovery code and an API key, cannot be overwritten, and the engine may have
  copied buffers before they were zeroed.
- On a machine with a keychain, anyone who can act as the logged-in user can unlock the
  engagement with no passphrase. That is the keychain's purpose; the OS login and screen lock
  protect it.
- Open follow-ups from the reviews of P1-T2 and P1-T3 are tracked in #93 and #91.

### 5.2 The store (`packages/store`)

- **The only SQL in the repo** (`check:location`). Every sensitive column passes through the
  column codec; tables are STRICT.
- **SQLite settings**, set and read back on every open, refused if not honoured
  (`database.ts`): `journal_mode=WAL`, `secure_delete=ON` (freed pages zeroed),
  `temp_store=MEMORY` (no SQLite temp files), `foreign_keys=ON`, `trusted_schema=OFF` (views and
  triggers in an altered file cannot call functions), and caps on the page cache and the WAL.
- **Evidence copies** are `evidence/<blob-id>.enc`, where the blob id is a random UUIDv7, never
  the file's hash, so the folder does not reveal whether a known file is present. The SHA-256,
  original name and path are stored sealed.
- **Temp files** are sealed under a key that exists only in the process that made them, in the
  engagement's `tmp/` folder, which is emptied on every open and close (`temp-file.ts`).
- **Permissions**: on Linux and macOS, engagement folders are 0700 and files 0600, set again on
  every open so a widened mode is narrowed (`layout.ts`). Windows ignores modes; there the folder
  inherits the ACL of the data root, which defaults to `%LOCALAPPDATA%`.
- **The canary scans** (`packages/store/test/canary.test.ts`, and `apps/cli/test/canary-scan.ts`
  used by the ingest, search, memory, model and rules command tests) write a known string through
  the product paths and scan every file in the engagement folder, including `-wal` and `-shm`, for
  it in UTF-8, UTF-16, hex and base64.

What is in clear on disk, the complete list as the code stands:

- `engagement.toml`: format version, engagement id, creation time, classification, ISM version,
  the model endpoint URL given at `aa init`, the Argon2id parameters and salt, the wrapped keys,
  and the audit signing key record (the public key and the sealed seed). The endpoint here is
  trusted only after unlock checks it against the sealed `engagement.created` entry. The models
  set later with `aa model set`, hosted providers and API-key variable names included, are kept
  only in sealed audit entries.
- Each audit entry's id, sequence number and previous-entry hash (Amendment A2).
- `audit/seal.json`: format version, engagement id, entry count, head hash, signing time, public
  key and signature.
- `destroyed/<engagement-id>.json` after `aa destroy` (section 5.10), and crash reports
  (section 5.9), which hold no client data: the command name and the UTC day of the crash, never
  its time (#119); at most 20 are kept.

Accepted leakage, which a person with a copy of the folder can learn without a key:

- How often each blinded search token occurs, and the length of each chunk (BUILD-SPEC,
  Encryption formats). Token positions are not stored: each chunk's tokens are stored as a sorted
  bag (issues #123 and #127).
- After an engagement moves from the FTS5 backend to postings on a machine whose SQLite has no
  FTS5, the old `search_fts` table (blinded tokens only, the same leakage as above) cannot be
  dropped there; it stays until an FTS5-capable `aa` opens the engagement, and `aa destroy`
  removes it with the rest of the folder (#127).
- The number and approximate sizes of evidence files, rows and vector shards.
- The number of audit entries and when the last one was written (Amendment A2).
- File-system metadata the operating system keeps: creation and modification times, folder
  names (engagement ids) and the data root's location.
- That the engagement uses `aa`, its classification and ISM version.

`aa doctor` (P6-T4) checks that this SQLite takes every setting the engagement database needs
(`secure_delete`, `temp_store=MEMORY`, `trusted_schema` off, foreign keys) and enforces STRICT
tables, in an in-memory database; and that no folder or file under the data root has a group or
other permission bit (POSIX; links are not followed; Windows is skipped and relies on the
profile's inherited ACL). It reports a wide path, and narrows it to owner only when run with
`--fix-permissions`; the store also narrows an engagement's own files each time it opens them
(`packages/store/src/host-check.ts`, `apps/cli/src/doctor/host-checks.ts`). Not yet done: the spec's
refusal to create an engagement on a Windows network share without `--allow-network-share` is not
implemented.

Rows in the other tables (#102, decision 0006): each lock records, in its `engagement.locked`
entry, a count and a SHA-256 over the sealed bytes of every row of each table the engagement
keeps rows in, and the next unlock checks the stored rows against it. A row replayed from an
older copy, rolled back or deleted while the engagement was locked is
`SECURITY_TAMPER_DETECTED` (`packages/audit/src/rows.ts`). Limit: a session that ends with no
lock (a crash, a kill) leaves no record, so a change made after it and before the next clean
lock is not found.

### 5.3 The audit log (`packages/audit`)

- Every action is an entry in `audit_log`. An entry's time, actor, action and payload are sealed
  columns; its id, sequence number and previous-entry hash are in clear (Amendment A2). Payloads
  never carry evidence text, queries, prompts, replies or keys: they are closed schemas of ids,
  counts and fixed values (`AuditEvent` in `packages/core/src/schemas/audit.ts`).
- Each entry's SHA-256 covers the engagement id and every column of its stored row, sealed ones
  included, under a domain tag, with a typed, length-delimited encoding (`chain.ts`,
  `canonical.ts`). The first entry links to a genesis value bound to the engagement, so a chain
  cannot be moved to another engagement.
- The head is signed with the engagement's Ed25519 key and written to `audit/seal.json` after
  every append; the writer never inserts a second entry while one is unsigned (`log.ts`).
- `aa audit verify` needs no unlock and no key but the public key. It checks numbering, links and
  the signature, and reports `intact` (exit 0) only when checked against a trusted key: the one
  `aa init` pinned in the OS keychain, or `--public-key`. Without one it reports `consistent`
  (exit 1), which proves the log self-consistent but not who signed it (`verify.ts`,
  `apps/cli/src/commands/audit.ts`).
- Unlock decrypts every entry with DK and checks that the first is the engagement's creation.
  The only state it repairs is what a crash of its own writer leaves (at most one unsigned entry,
  recorded as `audit.resealed`); anything else, a missing seal included, is
  `SECURITY_TAMPER_DETECTED` (`recover.ts`).
- Model calls are audited with provider, host, model, the model id and version the server
  reported, prompt version, chunk ids, memory item ids, request and response bytes and token
  counts; never the prompt, the reply or a key.

- Rollback (#100, decision 0006): putting back an older database together with its matching
  older seal passes every check made inside the folder, so the anchor is kept outside it.
  `aa audit verify` prints a `record` line, `<entries>:<head>`, and `--expect-head` checks a
  recorded one later: a log with fewer entries, or a different hash at that entry, is
  `rolled_back` (exit 2). `aa seal` writes the same pair into the signed manifest.
  The whole engagement folder put back as one also puts back an older model choice (#122): the
  model config is read from the sealed `model.configured` entries in the log, so a rolled-back
  log holds the older provider and host, and only `--expect-head` (or the manifest's pair) shows
  it. The hosted gate is still checked before every model call, so an older choice cannot send
  an OS, P, S or TS engagement to a hosted model; it can only bring back a provider the assessor
  had since replaced.
- One writer (#103, decision 0006): opening an engagement takes an OS lock on
  `<data root>/locks/<engagement id>.lock` (SQLite's exclusive locking mode, so `fcntl` or
  `LockFileEx`) and holds it until the session locks; a second `aa` process is refused with
  `USER_CONFLICT`. The OS drops the lock when the process ends, a crash included
  (`packages/store/src/instance-lock.ts`).

### 5.4 The parse sandbox (`packages/sandbox`, `packages/parse`)

- Each file is parsed by `aa __parse`, a child of the same binary started with `Bun.spawn`, with
  an environment of `AA_PARSE=1` only. Bytes go in over stdin and structured text comes back over
  stdout in length-prefixed frames, so the parser writes no files (`runner.ts`, `framing.ts`).
- On Linux and macOS the child leads its own process group and every kill is `SIGKILL` to the
  whole group, so a grandchild cannot outlive it (`process-group.ts`). A kill never goes to pid
  0 or 1. On Windows the child is put in a Job Object of its own before it is sent any input,
  and closing the job kills the whole tree (`job-object.ts`, #85, decision 0007).
- OS memory limit (#85): on Linux the child starts under `RLIMIT_DATA` of 16 GiB, set by
  `/bin/sh` just before it execs the worker and inherited by every process it starts
  (`os-limits.ts`). The figure counts address space, and Bun reserves up to about 6 GiB of it at
  start, so about 10 GiB is left to allocate; lower figures slowed or crashed the OCR parse. On Windows the job caps the whole tree's committed memory at
  2 GiB.
  macOS gets none: its shell refuses `ulimit -d` and its kernel does not apply `RLIMIT_DATA` to
  `mmap`. Where the limit cannot be set the parse is refused (`containment_unavailable`).
- Limits enforced by the parent (`limits.ts`): 60 seconds wall clock, 512 MB resident memory
  (sampled every 100 ms by a watchdog that fails closed; a sample that takes over 2.5 seconds
  fails, and a stuck `ps` or `tasklist` is killed), 200 MB in, 256 MiB out. The parent holds the
  file and the reply once each, and the child holds the request once (#86).
- Limits enforced while parsing (`packages/core/src/parse-limits.ts`): 10,000 entries and 2 GB
  uncompressed across the whole tree, compression ratio 100:1 per entry and per file with one
  100 KiB grace per file, nesting depth 3, 5,000 PDF pages; for OCR, 20 million pixels and 16,384
  pixels a side read from the image header before decoding, and 30 seconds per image. Zip-based
  documents are rebuilt from the checked records before their parser sees them; layouts no honest
  writer produces are refused. PDF parsing runs with `isEvalSupported: false`.
- The child takes the network away from itself before any parser loads: `fetch`, `WebSocket`,
  `XMLHttpRequest`, `EventSource` and Bun's `connect`, `listen`, `serve` and `udpSocket` are
  replaced with functions that throw and cannot be redefined (`packages/core/src/offline.ts`,
  `apps/cli/src/parse-child-offline.ts`). The OCR engine and its English data are compiled in and
  never download.
- The parent validates every reply against its zod schema and drops anything that does not
  match.

Residual risk: the child is the same binary running as the same user, with no operating-system
sandbox. A parser exploit that gets code execution could read files the user can read, or reach
the network through APIs the refusal does not cover (`node:net`, `node:http`, `node:tls`, Bun's
built-in `undici`, a worker started from a Blob URL; listed in `offline.ts`). The watchdog
samples the child alone, so a fast allocation can overshoot between samples, and a grandchild's
memory is not sampled. Behind it, the OS limit holds without sampling on Linux (per process: a
tree of grandchildren can each use up to it until the time limit) and on Windows (over the whole
tree). macOS has no OS memory limit on the child, so there the watchdog stays the memory
limit. On Linux and macOS a grandchild that calls `setsid` leaves the group and
escapes the kill, though not the data limit.

### 5.5 Egress (`packages/llm` only)

- `bun run check` (`check:network`) fails on `fetch`, `WebSocket`, `XMLHttpRequest`,
  `EventSource`, the node modules `net`, `http`, `https`, `tls`, `dgram`, `http2`, `dns` and
  `undici`, and Bun's network APIs anywhere outside `packages/llm`, tests included
  (`tools/checks/src/checks/network.ts`). No telemetry or crash upload exists (PRD SR-2).
- Two kinds of request do not go to a model server. One is the update check (Amendment A7, decision
  0014), made only when the user asks or has opted in: `releases/sites.ts` names the project's
  GitHub releases and GitHub's storage host, the one redirect it may follow, and `guarded-get.ts`
  refuses any other and caps the size and silence of every reply. It sends nothing about the user or
  an engagement. The other is a connector's (Amendment A8), made only when the assessor connects a
  provider or starts an import from it: section 5.13.
- Before every request the allow-list checks scheme, host, port and base path against the
  engagement's configured endpoint (`allow-list.ts`). The transport is the last check before
  bytes leave: requests outside the endpoint are refused, redirects are refused and never
  followed, certificates are always checked whatever `NODE_TLS_REJECT_UNAUTHORIZED` says, only
  allow-listed headers are sent, and replies over 16 MiB are cut off (`transport.ts`).
- A local endpoint is classified by its address, and requests go to the IP literal, so neither
  DNS nor the hosts file can move it; only the exact name `localhost` counts as loopback
  (`endpoint-host.ts`). Any proxy variable that would apply to a local endpoint makes `aa`
  refuse, because Bun's `fetch` would send even loopback traffic through it (`proxy-env.ts`).
- TLS is required for any host that is not loopback unless `--insecure-lan` was given at
  `aa init`; that choice is sealed in the `engagement.created` entry, and an endpoint edited in
  `engagement.toml` is refused at unlock as tampering.
- One model request at a time per engagement by default (`limiter.ts`, SR-9), also when several
  jobs run on it at once: its chat and embeddings clients share one queue (#302).

- The egress suite for hosted providers (A1-T5, #69) runs the evaluation matrix with every
  request routed to a local mock server: each hosted entry's traffic goes only to its own
  provider's host, over https, with its own key, and an OS engagement sends nothing to any hosted
  provider, refused before every call (`packages/eval/test/matrix/egress.test.ts`). Hosted
  models are called live only by manual workflows in the `runner` environment, with the bundled
  synthetic pack: Gemini by the evaluation workflow on `main` (owner decision on #110), and
  GLM-5.4 through a Modal endpoint by `.github/workflows/eval-modal-glm.yml` (#163), whose base
  URL must be a `*.modal.direct` host (Modal's endpoint proxy, not a user's `modal.run` app).
- CI-only network access for GPU tuning (`.github/workflows/gpu-tune.yml`, #163; not product code,
  never run by a pull request). The GitHub runner installs the Modal client from
  `.github/gpu-tune/requirements.txt`, every package pinned by version and wheel hash, and calls
  Modal's API with the token in the `runner` environment. Modal's containers reach ghcr.io (the
  llama.cpp CUDA image, pinned by digest), GitHub releases (Bun, checked by SHA-256), the npm
  registry (`bun install --frozen-lockfile`) and Hugging Face (model files at a fixed commit, each
  checked by SHA-256 on every run). `llama-server` binds to 127.0.0.1 and `aa`'s evaluation sends
  only the bundled synthetic pack (`docs/gpu-tuning.md`).
- CI-only network access for the Ollama Windows arm64 check (`.github/workflows/ollama-arm64.yml`,
  #76; not product code, no secrets). The runner downloads one Ollama release from GitHub,
  checked by SHA-256, and two small models from Ollama's registry by tag. Ollama binds to
  127.0.0.1, and every prompt and engagement in the job is synthetic.
- `aa doctor --engagement <id>` (P6-T4) probes the engagement's chat and embeddings endpoints
  with one `GET models` each, with no key and no evidence, through the same allow-list and
  transport as a model call, so a certificate this machine does not trust fails the check. With
  `--offline` it sends nothing (`packages/llm/src/probe.ts`).

Not yet done: PRD SR-1's start-up refusal when the machine can reach the internet.

### 5.6 Hosted providers (Amendment A1)

- Off by default. A hosted endpoint for either role needs `--allow-hosted` on `aa init` or
  `aa model set`; `aa` prints a warning that the selected chunks go to that service over the
  internet, and the choice is recorded in a sealed `model.configured` audit entry.
- "Hosted" is decided by the endpoint's host, never the provider id: anything that is not
  loopback, a private address or link-local is hosted (`endpoint-host.ts`).
- Allowed only for engagements classified NC. For OS, P, S and TS the call is refused with exit
  code 2, at setup and again before every model call, failing closed on any unknown value
  (`hosted-policy.ts`). This follows the Australian Government guidance that security-classified
  and OFFICIAL: Sensitive information must not be entered into public generative AI services.
- https only. A fixed provider id (OpenAI, Anthropic, Gemini, OpenRouter, Vercel AI Gateway) is served only from its
  pinned base URL (`provider-hosts.ts`); an API key is never sent over plain http off the machine.
- API keys come only from the OS keychain, in an entry bound to the provider id and the
  endpoint's origin so a key is never returned for another host, or from an environment variable
  named at run time (`api-key-lookup.ts`). They are never taken as a command-line option and never
  written to config, logs, the audit log or the terminal. Consumer subscription logins are not
  supported ([`providers.md`](providers.md)).
- Minimisation still applies: only selected chunks are sent and every call is audited by size and
  chunk ids.

Residual risk: on an NC engagement with a hosted provider, the selected chunks leave the
machine and the provider's retention and training terms apply. The classification is what the
assessor declared at `aa init`; `aa` cannot check that the evidence matches it.

### 5.7 Guards and prompt injection (`packages/guards`)

The guards (P5-T2) are deterministic checks, run with no model, that every proposal must pass
before it is recorded (`guards.ts`):

- `citation-exists`: every cited span id is an evidence chunk in the store.
- `quote-match`: every quote is in its cited span, word for word after whitespace normalisation,
  and long enough to show the evidence.
- `vocabulary`: the outcome is one of the IRAP outcomes.
- `evidence-quality`: the rating is Excellent, Good, Fair or Poor, and no higher than the cited
  evidence allows (policies and procedures cap at Poor, scans at Fair).
- `unsupported-effective`: with no verified citation, only outcomes that need no evidence are
  allowed.
- `injection`: a proposal is refused if it cites text that the screen flags as instructions to an
  AI system, or if its rationale repeats such text (`injection.ts`).

A failing proposal gets one retry with the guards' messages, then is marked for the assessor.
The guards never change a proposal. They run in the evaluation suite and in the product's agent loop
(`packages/agent/src/propose.ts`, P5-T3, #49), which has read-only tools and wraps evidence as quoted
data. A human then accepts, edits or rejects on the review screen (P5-T5, #51).

Ask verifies every citation against a chunk sent in the request and screens both the quoted evidence and the draft. Its source locations come from stored chunk metadata. An insufficient-evidence result describes the retrieved context. Withheld answers expose fixed reason codes. The model may state a review state for a cited revision as a claim. Each claim is checked against the complete metadata lines of its citation and the assessor's cutoff. A claim that contradicts those fields has the answer replaced by the conclusion the fields support. An answer that assesses a policy's approval or review currency without claims that verify is withheld. Operating effectiveness requires separate evidence. Other free-form answers still require the assessor to check the conclusion against the cited sources.

Residual risk: the injection screen uses narrow cues so ordinary policy wording is not flagged,
so it will miss injections phrased in other ways. The defence does not rest on it: the model has
no write tool, cannot set an outcome, and every proposal goes to a human.

### 5.8 The offline bundle and supply chain (`tools/build`, `tools/release`)

- One executable per platform, built with `--no-compile-autoload-dotenv` and
  `--no-compile-autoload-bunfig`, so a stray `.env` or `bunfig.toml` in an evidence folder cannot
  change behaviour. No native addons, `bun:ffi`, `eval` or `new Function` in product code; React
  DevTools is compiled out ([`BUILD-SPEC.md`](BUILD-SPEC.md), Build rules).
- Exact-pinned dependencies from an approved list, installed with `--frozen-lockfile`; the repo
  checks fail on an unapproved package or licence.
- Releases: reproducible builds, `SHA256SUMS` over every file, a minisign signature over it,
  macOS signing and notarisation, Windows Authenticode, a CycloneDX SBOM from `bun.lock` and a
  licence report ([`release.md`](release.md)).
- The installer checks the signature and checksums on a connected machine and again on the
  offline one ([`offline-install.md`](offline-install.md)). `aa doctor`'s `bundle` check compares
  the running binary with its line in the bundle's `SHA256SUMS`, which catches a binary changed
  after unpacking, not a bundle replaced as a whole: the minisign check does that.
- Before it signs `SHA256SUMS`, the release workflow installs and runs `aa doctor --offline` on
  each of the six platforms with networking blocked ([`offline-install.md`](offline-install.md),
  step 4).
- The model server and model weights are the assessor's, not shipped
  ([`model-setup.md`](model-setup.md)).

The minisign public key is published in [`SECURITY.md`](../SECURITY.md) and in the install guides, and is
built into the binary for `aa update`. Releases are not code-signed yet: no Developer ID or Authenticode
certificate is in the release environment, so the signed checksums are what ties a download to the
project (decision 0009).

**Updates from the app (Amendment A7, decision 0014).** Whoever controls the network, or the GitHub
release, must not be able to run code on the assessor's machine. The minisign signature over
`SHA256SUMS` is checked before an installer is downloaded, with the public key built into the
binary (`apps/cli/src/update/release-key.ts`, `packages/crypto/src/minisign.ts`); the signed comment
must name the version offered, so an old release cannot be replayed as a new one; and the
installer must match its signed checksum before it is run. A failure at any step deletes the
download and is refused with exit code 2. Release notes are unsigned: they are shown as plain,
terminal-safe text. What is left: whoever holds the release key can sign a malicious update, and
a program already running as the assessor could swap the file between the check and the install
(out of scope, section 4).

### 5.9 Logs and crash reports (`apps/cli`)

- The JSONL logger writes a field only if its key is allow-listed and its value passes a closed
  schema; event names come from a closed set; errors are reduced to name and code. `--debug` adds
  fields but keeps redaction (`apps/cli/src/logger.ts`, `packages/core/src/log-fields.ts`).
- An unexpected error exits with code 3 and saves a crash report built field by field from closed
  sets: version, platform, the command name, the error's built-in class and a known code, and up
  to 24 stack locations in `aa`'s own or bundled source files. Never the message, stack text,
  arguments, environment, paths or any engagement data. Reports are 0600 in a 0700 folder and are
  never sent anywhere; `aa support` shows only reports that pass the strict schema
  ([`pilot-support.md`](pilot-support.md), `apps/cli/src/support/`).
- The recovery code is printed once at `aa init`, and with `--json` it is in the JSON on stdout:
  a run whose output is logged or kept in scrollback keeps it there. The help text says so.

Redaction review (P6-T4, #56). Every way text leaves a command was read again: an `AaError`
prints its fixed message and code, never its cause, on stderr and in `--json`
(`apps/cli/src/output.ts`); the logger and crash reports are built from closed sets as above; the
parse child's stderr is discarded by the sandbox (`packages/sandbox/src/runner.ts`), so Bun's
default crash text there never reaches the terminal; `aa support` carries only the doctor
checks' names and statuses, not their detail; `aa doctor`'s own detail lines hold an error code,
a host and port, or a path relative to the data root (engagement ids and blob ids, never an
original file name). `aa export` refuses a justification that holds a secret and flags
personal information (P6-T2). No change was needed beyond the new checks; the review has not
been repeated by the security owner.

### 5.10 Destroying an engagement (SR-13)

`aa destroy` needs the passphrase or the recovery code (never the keychain alone). It signs a
destruction record with the audit key and keeps it in `destroyed/` outside the folder, verifies
it, deletes the KEK from the keychain, sets aside and shreds the manifest that holds every other
wrap of DK, then removes the files. A re-run finishes an interrupted erase only when the
kept record verifies against the pinned audit key or `--public-key`
(`apps/cli/src/engagement/destroy.ts`).

Residual risk: copies of `engagement.toml` made earlier (backups, snapshots, sync tools, SSD
blocks not yet erased) are out of reach. With the passphrase or recovery code, such a copy still
opens any surviving copy of the data. `aa destroy` says so when it finishes.

### 5.11 Exports, the sealed pack and the idle lock

- **Exports (P6-T1, #53; P6-T2, #54).** `aa export` builds the controls matrix (XLSX, CSV) and
  the report draft (DOCX, Markdown) from assessor decisions only and stores them encrypted in
  `exports/`. With `--out` they are written in clear to a new folder, each file created new with
  mode 0600, never over an existing file, and the write is audited by format and count, not path.
  Plaintext copies there are the assessor's to look after.
- **`aa seal` and `aa audit export` (P6-T3, #55).** `aa seal` checks every evidence copy
  against its SHA-256, then writes a new folder with the decrypted audit trail, the stored
  exports and a `manifest.json` signed with the audit key that lists every file's SHA-256 and
  size and the audit head; recorded as `engagement.sealed` (`packages/export/src/seal.ts`).
  `aa seal verify` checks a pack offline with only the public key: a changed, missing, renamed
  or added file is found (`verify.ts`). The pack is in clear, like any `--out` folder. Its
  manifest records the audit head and entry count, which `aa audit verify --expect-head` can
  check against a later log (#100).
- **Idle lock (P6-T4, #56).** Each `aa` process is one session and locks when its command ends.
  The review screen, the one single command that waits on the assessor, also locks after 15 minutes
  with no key (`AA_IDLE_LOCK_MINUTES`, 1 to 1,440): it records `engagement.locked` with reason
  `idle`, closes the store, drops DK and every derived key, and closes the screen; a decision
  tried after that is refused (`apps/cli/src/engagement/idle.ts`, `review/run.ts`).
- **The interactive app (`aa tui`, P12, #181).** The app keeps one engagement open for the
  session, behind the same idle lock as the review screen (any key resets it; work already
  running finishes first), and locks it on quit, lock or switch, each recorded as
  `engagement.locked`. The conversation, question history, answers and command output are held
  in memory only and drawn on the terminal's alternate screen, so they are not written to disk or
  left in the scrollback; Ctrl-L and quitting drop them. Passphrases are typed
  into masked fields. Every action calls the same code as its `aa` command, so the hosted gate
  (section 5.6), the audit records and the review-only outcomes are unchanged; the model picker
  ends in `aa model set`'s own code and asks before any hosted endpoint (`apps/cli/src/tui`,
  decision 0004).
- **Keychain check (P6-T4).** `aa doctor` reads one unused keychain entry and writes nothing. No
  keychain is the documented headless fallback on Linux and a failed check on macOS and
  Windows.

### 5.12 The desktop app (`apps/desktop`, P14, decision 0010)

- **Shape.** A Tauri 2 shell (Rust, no product logic, no key) draws a React webview and starts
  `aa __gui` as a child process. The two talk over that process's standard input and output in
  JSON lines, each parsed with the `GuiRequest` or `GuiEvent` schema in `@aa/core`; a line that
  fails is refused and the channel stays up. There is no port, socket or local server, so no
  other process or web page can reach the engine. A release build starts only the engine that its
  installer put beside it; `AA_DESKTOP_SIDECAR` works in debug builds only
  (`src-tauri/src/sidecar.rs`).
- **The engine does the work.** Every screen calls the same handlers as the terminal app, so keys,
  unlock, the hosted gate (section 5.6), the audit records and review-only outcomes are those of
  `aa`. Passphrases, recovery codes and API keys go to the engine once over stdio, typed into
  masked fields that are cleared after sending; the engine never echoes them back in an event.
- **The webview.** It loads only the bundled assets, under a strict content security policy
  (`default-src 'self'`, no inline script, `connect-src` limited to Tauri's IPC). Navigation to
  any other origin, new windows and deep links are refused (`window.rs`), the prototype is frozen,
  and the shell has no updater of its own (the engine checks and installs updates, section 5.8), shell, deep-link or devtools feature. Only the dialog, opener and
  single-instance plugins are used; the main window's capability allows only starting the
  sidecar, its events, open and save dialogs and reveal in folder (`capabilities/main.json`).
- **Native dialogs.** Open and save dialogs return a path the assessor picked; the path goes to
  the engine as a field value, as on the command line. "Reveal in folder" shows only the output
  folder the assessor gave an action, once that action has finished with no error; it opens the
  file manager there and runs nothing.
- **WebView storage.** Engagement data is held in memory only and cleared on lock, quit and the
  idle lock. Local storage holds one key of app settings (theme, text size, idle minutes, data
  folder, whether to check for updates at start, setup finished), checked by a schema; it holds no client data, not even the assessor's
  name. On Windows, WebView2 keeps its profile in the app's own folder and writes no crash dumps.
  The end-to-end test searches the data folder and the webview's storage for the engagement name
  and passphrase in clear after a run (`apps/desktop/test/e2e`).
- **Limits.** The webview engine is the operating system's (WebView2, WebKit, WebKitGTK), kept up
  to date by the OS, not by this project. Whoever can act as the logged-in user can drive the app
  as they can drive `aa`; the OS login and screen lock protect it, as in section 5.1.

### 5.13 Connectors (Amendment A8, decision 0015)

The calls and the readers are in `packages/llm/src/connectors`, consent, keys and the import in
`apps/cli/src/connectors`, request signing in `packages/crypto/src/request-signing.ts`, and storage
from memory in `packages/ingest/src/collected.ts`.

- **Egress.** Connector requests are made only by `packages/llm`, to the calls in that connector's
  fixed table, over https with checked certificates. An entry is a host, a method, a path and, where
  the provider names the operation in a header or a parameter (AWS), that operation: there, a read
  and a delete can share the first three. A call that is not in the table is refused before it is
  signed or sent. No table holds a call that changes the client's system. A redirect is
  refused unless the table names its target, and the key never goes to that target. A proxy set in the environment is
  allowed, named in the preview and recorded, since one with its own trusted certificate can read
  what passes.
- **Consent.** An engagement has no connector until the assessor agrees to one. For OS, P, S and TS
  they also confirm that this computer and network are authorised for the data, when they connect and
  at the start of every later import, before anything is asked of the provider, and the answer is
  recorded with each collection. `aa` cannot check that claim.
- **Who starts it.** Only the assessor, after a preview. The model's tools read the local store
  alone, so text planted in evidence cannot make `aa` contact a provider.
- **What the provider learns.** The key, what was asked for and when, and this computer's network
  address. Nothing about the engagement's name, evidence, questions or findings.
- **Keys.** A pasted key has one keychain entry for each engagement and connector, removed on
  disconnect and on destroy. One in a named environment variable is read when needed and never
  stored. Neither is ever in config, logs, the audit log, crash reports or prompts, and only the
  provider can revoke it.
- **Parsing.** Every document collected is parsed in the child of section 5.4, repository source read
  for the security profile included, never in the process that holds the keys. The one exception is a
  provider's own API reply (decision 0015): the main process reads it, beside the keys, only to take
  out the fields that are kept. The runtime reads JSON, and a small reader reads the XML of AWS's
  older services: it refuses document types and comments, decodes no entity but XML's own five, and
  bounds depth (`connectors/aws/xml.ts`). Only fields named in the code are kept, each on one line.
- **Application logs (decision 0016).** Vercel runtime logs are read only when the assessor turns on
  their own switch, which is off each time the form opens. The query selects a fixed list of fields
  that leaves out visitors' addresses, countries and browsers, and never starts more than 30 days
  back. Messages are masked like any collected text, but may still hold personal data or a secret
  with no known shape.
- **What a key can still do.** Google takes no read-only token for IAM, Cloud SQL and Cloud KMS, and
  AWS, Azure and Vercel keys carry whatever rights the client gave. There the client's own roles and
  the fixed table are what stop a change, not the key.
- **What is stored.** Bytes stay in memory until ingest seals them. Values that look like secrets
  are masked in text first. A document that cannot be masked is checked by its extracted text, and
  left out and named if it holds one, or if not all of its text could be read. Values an assessment does not need are dropped as the reply is read. The
  account and scope are client data, so they are kept only in sealed audit entries and in the
  collection record, which is evidence like any other.
- **Truthfulness.** A sealed audit entry says a collection started before its first document is asked
  for, and another how it ended. Its record is stored as evidence at the end, with what was asked for, returned, refused, cut short, masked and left out.
  One that a crash cut off is reported at the next unlock, so partial evidence is not taken for the
  whole.

Residual risk: a pasted key opens the client's system until it is revoked, and a program running as
the assessor can read the keychain (section 4). A fault in reading a provider's reply runs in the
process that holds the keys. A Vercel token cannot be made read-only, so a stolen one could write.
Masking is by pattern and misses secrets with no known shape. A provider or client that wants to
mislead can return false data over a genuine connection: a collection proves what the API said, not
that it is true.

## 6. How the claims are checked

| Check | Runs | Where |
|---|---|---|
| `check:network`, `check:location`, `check:deps`, `check:approved-deps`, `check:licence` | Every commit (`bun run verify`) | `tools/checks` |
| Canary scans of the engagement folder, `-wal` and `-shm` included | Every commit | `packages/store/test/canary.test.ts`, `apps/cli/test/canary-scan.ts` |
| Crypto property tests: round trips, tampering, nonce uniqueness over a million seals | Every commit | `packages/crypto/test` |
| Hostile files: zip bombs, malformed archives and documents, oversized images, entry names that try to leave their folder | Every commit | `packages/parse/test`, `packages/sandbox/test`, `packages/core/test/parse.test.ts`, `apps/cli/test/ingest-binary.test.ts` |
| Allow-list, hosted policy, proxy and transport tests | Every commit | `packages/llm/test` |
| Audit tamper tests (edit, delete, reorder, replay) and unlock refusals | Every commit | `packages/audit/test/tamper.test.ts`, `apps/cli/test/unlock-refusals.test.ts` |
| Crash report canary property test | Every commit | `apps/cli/test/crash-report.test.ts` |
| Hosted egress suite: every request routed to a local mock, refused for OS and above | Every commit | `packages/eval/test/matrix/egress.test.ts` |
| Sealed pack: tampering with any file is found offline | Every commit | `packages/export/test`, `apps/cli/test/seal.test.ts` |
| Doctor checks (keychain, SQLite, permissions, endpoint TLS) and the idle lock | Every commit | `apps/cli/test/doctor-host.test.ts`, `packages/llm/test/probe.test.ts`, `apps/cli/test/review.test.ts` |
| Platform smoke tests on all six targets | Every pull request | CI |

## 7. Statements for sign-off

These need a decision by the product owner, the security owner or the IRAP adviser before this
document is relied on. Each is listed with its evidence in [`security-signoff.md`](security-signoff.md)
for the security owner to tick:

1. The out-of-scope list in section 4, especially malware running as the assessor while unlocked.
2. The accepted leakage in section 5.2.
3. Keychain-only unlock on machines with a keychain (section 5.1).
4. The parse child having no OS-level sandbox beyond its process group or Job Object and the OS
   memory limit, and macOS relying on the watchdog for memory (section 5.4, decision 0007).
5. Shipping without the network-share refusal, or making it a blocker for v0.1.0; and the
   limits of the single-writer lock (#103), the rollback anchor kept by the assessor (#100) and
   row checks made only at a clean lock (#102), decision 0006.
6. The residual risk of hosted providers on NC engagements (section 5.6).
7. The limits of crypto-shredding with older copies of `engagement.toml` (section 5.10).
8. The hardening pass (P6-T4, #56): the idle lock covering the review screen, the terminal app and
   the desktop app, the redaction review in section 5.9, and `aa doctor` changing wide permissions only
   when run with `--fix-permissions`.
