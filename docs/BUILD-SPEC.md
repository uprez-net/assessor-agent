# Assessor Agent: build specification for coding agents

2026-12-15 · @Nabeel Wasif

## How to use this document

This is the single source of truth for building Assessor Agent (`aa`). It is written for coding agents first and human reviewers second. Every rule here is meant to be followed literally. If something here is unclear or seems wrong, stop and raise it in the pull request description; do not guess.

**Order of precedence when documents disagree**

1. This build specification.
2. The [product requirements doc](./PRD.md) (PRD), which defines what the product must do (FR-, SR- requirement ids).
3. The [implementation plan](./IMPLEMENTATION-PLAN.md), which gives the reasoning behind the language choice and milestones.

**How a coding agent should work from it**

- Pick one task from the Phases section. Each task has an id (for example `P2-T3`), the package it lives in, inputs, outputs, the PRD requirements it satisfies, acceptance criteria and a definition of done.
- One task is one pull request. Do not combine tasks. Do not start a task whose dependencies are not merged.
- Read the Principles, Guardrails and Package decisions sections before writing any code. They apply to every task.
- Use the sub-agent prompt template in the Appendices when an orchestrating agent hands a task to a worker agent.
- Cite requirement ids in commit messages and pull request titles, for example `feat(rules): evidence register (FR-40) [P3-T1]`.

**Words used with fixed meaning**

- **Must** and **never** are hard rules; a pull request that breaks one is rejected.
- **Should** is the default; breaking it needs a written reason in the pull request.
- **Engagement**: one IRAP assessment, with its own folder, key, evidence, index and audit log.
- **Evidence**: any file the assessor ingests from the client.
- **Proposal**: a model-generated suggestion (outcome, gap, mapping) that a human must accept, edit or reject.

## Non-negotiable principles

These eight principles override convenience, speed and any suggestion from a model. Each has a check that CI or a reviewer runs.

| # | Principle | What it means in code | How it is checked |
|---|---|---|---|
| P1 | **Local first** | The binary works with no internet. The only network peer is the model endpoint the assessor configures (localhost or a LAN address). No telemetry, no update check unless the user asks for one (Amendment A7), no connector unless the assessor connects one (Amendment A8), no CDN downloads, no font or model fetches at runtime. | Lint rule bans `fetch`, `net`, `http`, `tls`, `dgram`, `WebSocket` outside `packages/llm`. An egress test runs every command with networking blocked except one mock endpoint. |
| P2 | **Encrypted at rest, always** | Every byte derived from client evidence is encrypted before it touches disk: evidence copies, extracted text, file names, chunks, tokens, vectors, proposals, decisions, RFIs, audit payloads, exports in progress. There is no plaintext mode. | A test ingests a file containing a known canary string, then scans every file in the engagement folder (including SQLite `-wal` and `-shm`) for the canary. Any hit fails the build. |
| P3 | **Data security over features** | Least privilege everywhere: hostile files are parsed in a separate killable process; the model gets read-only tools; secrets never reach logs, prompts, crash output or the terminal history. | Hostile-file suite, prompt-injection suite, log-redaction tests. |
| P4 | **Human decides** | The model proposes; only an assessor's action creates an outcome. Nothing is exported that a human did not accept or edit. | Schema makes `Outcome` constructible only from a `Decision`; export refuses unreviewed rows. |
| P5 | **Deterministic before generative** | Anything a rule can do (registers, coverage, currency, cross-references, lint) is done without a model and works with no model configured. | Phase 3 tasks run in CI with the model client stubbed to throw. |
| P6 | **Lightweight** | One executable per platform, no Docker, no database server, no Python, no background daemon of our own. Idle RSS under 150 MB; ingest under 600 MB including the parse child; parse child capped at 512 MB. | Memory budget test in CI on each platform runner. |
| P7 | **DRY with one source of truth** | Each concept is defined once: zod schemas in `packages/core` drive types, database codecs, model output contracts, CLI output and export columns. Crypto lives only in `packages/crypto`. ISM data is only loaded by `packages/controls`. | Biome rule plus a repo check that fails on duplicate schema names, direct `crypto.subtle` use outside `packages/crypto`, or SQL outside `packages/store`. |
| P8 | **Verifiable** | Every action is in a hash-chained, signed audit log; every release is reproducible from a pinned lockfile and signed. | `aa audit verify`; release job rebuilds and compares hashes. |

If two principles conflict, the lower number wins, except that P2 and P3 (encryption and security) are never traded away for anything.

## Platform matrix

Six targets, all first class. A feature is not done until it passes on all six.

| Target | Bun compile target | CI runner (smoke tests) | Keychain backend | Notes |
|---|---|---|---|---|
| Linux x64 | `bun-linux-x64` | `blacksmith-4vcpu-ubuntu-2404` | libsecret via `Bun.secrets`; passphrase on headless servers | Main build host; all six binaries are cross-compiled here |
| Linux arm64 | `bun-linux-arm64` | `blacksmith-4vcpu-ubuntu-2404-arm` | as above | Also ship `-musl` variants for Alpine-style servers |
| macOS x64 | `bun-darwin-x64` | `macos-15-intel` | Keychain | Signed and notarized |
| macOS arm64 | `bun-darwin-arm64` | `blacksmith-6vcpu-macos-26` | Keychain | Signed and notarized; JIT entitlement required |
| Windows x64 | `bun-windows-x64` | `blacksmith-4vcpu-windows-2025` | Credential Manager (`persist: "local"`) | Authenticode signed; icon and metadata set on a Windows runner |
| Windows arm64 | `bun-windows-arm64` | `windows-11-arm` | Credential Manager | Native since Bun 1.4 |

**Build rules**

- Bun version pinned in `.bun-version` and `package.json` `engines` (at least 1.4.4). Upgrades are their own pull request with a full six-platform run.
- Build command per target: `bun build apps/cli/src/main.ts --compile --target=<target> --format=esm --minify --sourcemap=linked --bytecode --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile dist/<target>/aa`. The two `no-compile-autoload` flags are mandatory, so a stray `.env` or `bunfig.toml` in an evidence folder cannot change behaviour. Since P2-T5 (#77) `tools/build` runs the same options through `Bun.build` in process, adding the OCR worker thread's script as a second entrypoint (`ocr-worker.js` next to the entry) and a plugin that compiles in tesseract.js-core's inlined-WASM builds (one SIMD, one plain). It is the one build runner: `bun run build:*` call it in process, and `tools/release` runs it in a child process with its own output folder and reproducible environment. The build sets `root` to the repo root and defines `import.meta.url`, `import.meta.dir` and the other module-location globals (and CommonJS `__filename`/`__dirname`) to the binary's embedded root, so no build-machine path is compiled in and two checkouts in different folders build identical binaries; product code must not depend on its own source path. The owner's decision on #77 (2026-12-16) adds three rules: the output is ESM (`--format=esm`), because the default CommonJS bytecode output rejects the top-level await in Ink and yoga-layout; a plugin compiles Ink's own DevTools module (`ink/build/devtools.js`, which Ink's reconciler imports only with `DEV=true` and when `react-devtools-core` resolves, and which imports that optional peer, never installed, and a check that dials `localhost:8097`) in as an empty module, so neither Ink's DevTools hook nor React DevTools is in the binary and `DEV=true` connects nowhere (PR #105 review B1); and a darwin-x64 binary cross-compiled by Bun, which keeps Bun's own Developer ID signature that no longer matches (so the keychain refuses `Bun.secrets`), is re-signed ad hoc (`codesign --force --sign -`) wherever it runs unsigned: in CI's macOS smoke test, and by `tools/build` for a dev build into `dist/` (on a Mac; elsewhere it prints the command). The release tool's builds stay as compiled, so they reproduce on any host; shipped darwin binaries get their Developer ID signature in the release workflow. `tools/build` writes only to `dist/` or a folder under it, and refuses an output folder that a symbolic link sends out of the real `dist/`.
- Do not use Bun's experimental `--aot` mode; it cannot cross-compile.
- **No native addons (****`.node`**** files) and no ****`bun:ffi`**** in product code.** They break cross-compiling or need per-platform shared libraries. The only exception is the Windows Job Object helper described in the Security section (`packages/sandbox/src/job-object.ts`, decision 0007), the one file `check:location` lets use `bun:ffi`.
- Embedded assets (ISM OSCAL snapshot, OCR language data, report templates) are added with `with { type: "file" }` imports and read through one `assets` module.
- Paths: always `node:path` and `os.homedir()`; never hard-code `/` or `\\`. Default data root: `$XDG_DATA_HOME/assessor-agent` on Linux, `~/Library/Application Support/Assessor Agent` on macOS, `%LOCALAPPDATA%\\Assessor Agent` on Windows, overridable with `--data-dir` or `AA_DATA_DIR`.
- File permissions: create engagement folders with mode `0700` and files `0600` on Linux and macOS; on Windows rely on the user profile ACL and refuse to create engagements on network shares unless `--allow-network-share` is passed.
- Terminal: respect `NO_COLOR`, work in Windows Terminal, PowerShell and `cmd.exe`, and degrade to plain output when stdout is not a TTY.

**Expected sizes (measured on Linux, Bun 1.4.4)**: binary about 90 to 110 MB; trivial command idle RSS about 17 MB; review screen about 52 MB.

## Package decisions

These are final. Coding agents must not add, swap or upgrade a dependency; propose it in a pull request description instead, and a human decides. Versions were checked on 15 December 2026 by test builds in a Linux sandbox and the cited sources; items marked verify were not tested on that platform and are the first job of Phase 0.

**Built into Bun, so no package**: `bun:sqlite`, Web Crypto (AES-256-GCM, HKDF, Ed25519), `node:crypto` `argon2Sync` (Argon2id), `Bun.CryptoHasher` (SHA-256), `Bun.secrets` (OS keychain), `Bun.TOML`, `Bun.randomUUIDv7()`, `Temporal`, `node:util` `styleText` (colour), `Bun.spawn`, `bun test`.

| Area | Decision | Version | Licence | Why | Rejected |
|---|---|---|---|---|---|
| Runtime and packaging | Bun, `bun build --compile` | 1.4.4 or later | MIT | Cross-compiles all six targets from one Linux job, including Windows arm64 | Node SEA (still experimental), Bun `--aot` (no cross-compile) |
| CLI parsing | commander (+ `@commander-js/extra-typings`) | 15.1.0 | MIT | No dependencies, typed subcommands, mature | citty (younger), yargs and clipanion (heavier) |
| Terminal UI | Ink with React | 8.0.0 / 19.3.1 | MIT | Pure JavaScript, proven in Bun-compiled CLIs on all six platforms; review screen ran at 52 MB | OpenTUI (pre-1.0, native core, only three platforms in its CI); kept as fallback |
| Prompts and spinners | @clack/prompts | 1.9.0 | MIT | Small, good-looking setup wizard for `aa init` | inquirer (heavier) |
| Colour | `node:util` `styleText` | built in |  | No dependency needed | chalk, picocolors |
| Schemas | zod | 4.6.7 | MIT | One schema drives types, storage codecs and model output; `z.toJSONSchema()` feeds structured output | valibot, arktype |
| Storage | `bun:sqlite` + application-level AES-256-GCM | built in |  | Page-level encryption (SQLCipher) cannot be plugged into Bun on Linux or Windows; libSQL has no Windows arm64 build | SQLCipher, libSQL, better-sqlite3 (native) |
| Keyword search | SQLite FTS5 over HMAC-blinded tokens | built in |  | Search without storing plaintext words | Plain FTS on text (leaks content) |
| Vector index | Own TypeScript index in `packages/vector`: encrypted shards, 1-bit prefilter, int8 rescore | own code |  | Keeps vectors encrypted; 200k vectors scanned in about 110 ms | sqlite-vec (stores vectors in plaintext; needs custom SQLite on macOS), LanceDB, usearch, hnswlib (native addons) |
| Embeddings | Model server's `/v1/embeddings` endpoint |  |  | No native runtime in our binary; same server as the chat model | transformers.js and node-llama-cpp in-process (need native libraries, break cross-compile) |
| Embedding model | Qwen3-Embedding-0.6B, GGUF Q8_0, stored at 512 dimensions |  | Apache-2.0 | Permissive, long context, official Ollama tag, quality for its size | bge-small-en-v1.5 as the low-memory option (verify licence; *19 December 2026: MIT, from the model card; decision 0001, #76*) |
| LLM client | openai (chat completions only) behind our own `LlmPort` | 7.74.1 | Apache-2.0 | Zero dependencies; tools, streaming and JSON schema output work with llama.cpp, Ollama and vLLM | Vercel AI SDK (pulls a hosted gateway client, API churn) |
| Model server (documented, not bundled) | llama.cpp `llama-server` | latest release | MIT | One binary, no daemon, prebuilt for all six; grammar-constrained JSON | Ollama for laptops (Windows arm64 verify; *19 December 2026: native arm64 build verified in CI, decision 0001, #76*); vLLM for Linux GPU servers |
| PDF | unpdf | 3.1.0 | MIT (PDF.js Apache-2.0) | Positioned text, no native code; always `isEvalSupported: false` | mupdf.js (AGPL) |
| DOCX read | mammoth | 1.13.1 | BSD-2-Clause | Mature, small | own parser |
| XLSX read and write | hucre (pinned, fuzzed) | 1.4.0 | MIT | No dependencies; round-trip verified | exceljs (last release 4.4.0, October 2023; unpatched 2026 CVEs, see the note below), SheetJS npm `xlsx` (last npm release 0.18.5, March 2022; unmaintained on npm) |
| DOCX write | docx | 9.16.2 | MIT | Standard choice |  |
| Zip | fflate | 0.8.4 | MIT | Streaming, makes zip-bomb caps easy | yauzl |
| Email | postal-mime (.eml), @kenjiuno/msgreader (.msg) | 4.2.1 / 1.29.0 | MIT-0 / Apache-2.0 | Cheap, pure JavaScript (verify in compiled binary) |  |
| OCR (optional pack) | tesseract.js with bundled `eng` data (`@tesseract.js-data/eng` 1.0.0, `4.0.0_best_int`, SHA-256 recorded in tools/checks; owner decision in #75) | 7.0.0 | Apache-2.0 | Only pure-WASM OCR; must never download (verify offline start) |  |
| Logging | Own JSONL logger (about 100 lines) with redaction | own code |  | No worker threads, no secrets in logs | pino (worker threads) |
| IDs, config, time | `Bun.randomUUIDv7()`, `Bun.TOML`, `Temporal` | built in |  | No dependencies | ulid, smol-toml, date-fns |
| Lint and format | Biome | 2.6.11 | MIT | One fast tool | ESLint + Prettier |
| Type checking | TypeScript (native compiler) | 7.0.2 | Apache-2.0 | Fast `tsc` |  |
| Tests | `bun test` + fast-check for property tests | 4.11.0 | MIT | Built in; property tests for parsers and crypto | vitest |
| Supply chain (CI only) | `bun audit`, osv-scanner, CycloneDX SBOM from bun.lock via `tools/release` (decision 0003), minisign |  |  | All verify offline | cosign (keyless verify needs the internet) |

**Fallbacks recorded, not installed**: hash-wasm 4.13.0 (Argon2id if Bun's fails on a target), @napi-rs/keyring 2.1.3 (if `Bun.secrets` fails on a target), @opentui/core 0.9.18 (if Ink is too slow on 10,000-row lists), SheetJS community tarball (if hucre fails fuzzing).

**Spreadsheet library check (17 December 2026)**: the code reads and writes XLSX only with hucre 1.4.0 (in `parse`, `export`, `rules` and `eval`); neither `xlsx` nor `exceljs` is in `bun.lock`. Neither alternative should be adopted:

- **exceljs**: every release up to 4.4.0 is affected by CVEs published from August to November 2026 with no upstream fix, most of them triggered by reading a crafted workbook, which is this tool's main use. They include CVE-2026-78207 (prototype pollution via cell notes, CVSS 9.3), CVE-2026-78208 and CVE-2026-128347 (`addImage` path traversal), CVE-2026-128336 and CVE-2026-128337 (prototype pollution on load), and CVE-2026-128338 to CVE-2026-128346 (memory exhaustion, event-loop blocking and temp-file leaks on load). Snyk withdrew CVE-2026-78206 (decompression bomb) as not a vulnerability. Only an unofficial fork, `exceljs-hardened`, carries fixes. As of this date none of these CVEs is in the GitHub-reviewed advisory database, so `bun audit` would not report them. exceljs's own pinned ranges also hold back fixes in its dependencies (`unzipper` GHSA-2756-j7rr-9464, `uuid` GHSA-w5hq-g745-h8pq).
- **SheetJS npm `xlsx`**: no npm release since 0.18.5 (March 2022). That version has two high advisories, GHSA-4r6h-8v6p-xvw6 (CVE-2023-30533, prototype pollution, fixed in 0.19.3) and GHSA-5pgg-2g8v-p4x9 (CVE-2024-22363, ReDoS, fixed in 0.20.2); SheetJS publishes those fixes only on its own CDN, which is why the fallback above is its tarball and not the npm package.
- **hucre** 1.4.0 (released 2 December 2026, no dependencies) has no known advisory.

**The full dependency list**, which is the approved-dependency list for the repo:

```json
{
  "engines": { "bun": ">=1.4.4" },
  "dependencies": {
    "commander": "15.1.0",
    "@commander-js/extra-typings": "15.1.0",
    "zod": "4.6.7",
    "ink": "8.0.0",
    "react": "19.3.1",
    "@clack/prompts": "1.9.0",
    "openai": "7.74.1",
    "unpdf": "3.1.0",
    "mammoth": "1.13.1",
    "hucre": "1.4.0",
    "docx": "9.16.2",
    "fflate": "0.8.4",
    "postal-mime": "4.2.1",
    "@kenjiuno/msgreader": "1.29.0"
  },
  "optionalDependencies": { "tesseract.js": "7.0.0", "@tesseract.js-data/eng": "1.0.0" },
  "devDependencies": {
    "@biomejs/biome": "2.6.11",
    "typescript": "7.0.2",
    "@types/bun": "1.4.5",
    "@types/react": "19.3.4",
    "fast-check": "4.11.0"
  }
}
```

Pin exact versions (no `^` or `~`), commit `bun.lock`, and install in CI with `bun install --frozen-lockfile`. The `@commander-js/extra-typings` version must match commander's; check it in Phase 0.

## Architecture and repo layout

One Bun workspace. Packages depend only downward in the table; a package may import only the packages listed in its "May import" column. A repo check (`bun run check:deps`) enforces this graph.

| Package | Owns | May import | Network | Disk |
|---|---|---|---|---|
| `packages/core` | zod schemas, branded ids, error types, result type, constants, ports (interfaces) | nothing | no | no |
| `packages/crypto` | key hierarchy, AEAD seal/open, chunked file encryption, token blinding, Argon2id, Ed25519, keychain access | core | no | keychain only |
| `packages/assets` | embedded ISM OSCAL snapshot, templates, OCR data, read through one function | core | no | no |
| `packages/store` | the only SQL in the repo; migrations; encrypted row codecs; engagement folder layout | core, crypto | no | yes |
| `packages/audit` | hash-chained, signed audit log; `verify` | core, crypto, store | no | via store |
| `packages/controls` | ISM catalogue loading, baselines, applicability by classification, version pinning | core, assets | no | no |
| `packages/parse` | file-type detection, parsers (PDF, DOCX, XLSX, email, text, images, zip), positions | core | **no** | **read-only, one file** |
| `packages/sandbox` | spawns `aa __parse`, framing over stdio, timeouts, memory watchdog, result validation | core | no | no |
| `packages/ingest` | walks folders, hashes, encrypts copies, calls sandbox, chunks text, writes store | core, crypto, store, sandbox, audit | no | yes |
| `packages/vector` | encrypted vector shards, prefilter, rescore | core, crypto, store | no | via store |
| `packages/search` | tokeniser, blinded FTS, hybrid search, RRF fusion | core, crypto, store, vector | no | via store |
| `packages/memory` | engagement memory: assessor notes, decisions, house style, embedded and searchable | core, store, search, llm | via llm | via store |
| `packages/rules` | deterministic checks FR-40 to FR-50 | core, controls, store, search | no | via store |
| `packages/llm` | `LlmPort`, openai client wrapper, embeddings client, endpoint allow-list | core | **yes, configured endpoint only** | no |
| `packages/guards` | citation verification, quote matching, outcome-vocabulary checks, injection screening | core, store, search | no | no |
| `packages/agent` | tool registry (read-only), agent loop, prompts (versioned files), proposal creation | core, llm, search, memory, rules, guards, controls, audit | via llm | via store |
| `packages/export` | controls matrix XLSX, report drafts DOCX, Markdown, sealed package | core, store, controls, audit, crypto | no | yes |
| `packages/ui` | Ink components: review screen, progress, tables | core | no | no |
| `packages/eval` | synthetic evidence pack, labels, metrics, model comparison | everything except apps | via llm | yes (fixtures) |
| `apps/cli` | commander commands, wiring, config, logger | everything | via llm | yes |
| `tools/*` | release, licence gate, dependency-graph check, canary scan | dev only | CI only | CI only |

**Three boundaries that must never be crossed**

1. `packages/parse` never imports `crypto`, `store` or `llm`, never writes files and never opens sockets. It receives one file's bytes and returns plain structured text with positions. It only runs inside the sandbox child process.
2. Only `packages/llm` talks to the network, and only to endpoints in the engagement's allow-list (default `127.0.0.1`, `::1`, and the host the assessor typed in `aa init`).
3. Only `packages/store` writes SQL, and every sensitive column passes through `crypto` codecs. No package writes plaintext client data to disk, temp files included; use in-memory buffers or encrypted temp files from `store.tempFile()`.

**Engagement folder layout** (all files encrypted except `engagement.toml` metadata, which holds no client data):

```
<data-root>/engagements/<engagement-id>/
  engagement.toml        # id, created, ISM version, classification, model endpoint, wrapped keys
  db.sqlite              # rows with encrypted columns, blinded FTS, vector shards
  evidence/<blob-id>.enc # encrypted copies; blob-id is a random UUIDv7, never the file hash
  exports/               # encrypted until the assessor runs `aa export --out <path>`
  audit/seal.json        # latest signed chain head
```

**Ports and adapters**: `core` defines interfaces (`LlmPort`, `KeyStorePort`, `ClockPort`, `ParserPort`). Tests swap adapters; product code never imports an adapter directly except in `apps/cli/src/wiring.ts`.

## Data security and encryption specification

This section is the contract for `packages/crypto` and `packages/store`. Only those two packages implement it; everything else calls their functions. Changing anything here needs two human reviewers.

**Threat model in one paragraph.** We protect client evidence on an assessor's laptop or the assessor firm's server against: a lost or stolen device, other local users and processes, backups and sync tools copying the data folder, malicious files in the evidence (parser exploits, zip bombs, prompt injection), a model endpoint seeing more than it needs, and accidental leakage through logs, crash dumps, temp files or terminal output. We do not claim to protect against malware already running as the assessor's own user while an engagement is unlocked.

**Key hierarchy**

| Key | What it is | Where it lives | Used for |
|---|---|---|---|
| Data key (DK) | Random 256-bit, one per engagement | Only in memory, unlocked per session | Root of everything below, via HKDF-SHA256 with distinct `info` labels |
| Key-encryption key (KEK) | Random 256-bit, one per engagement | OS keychain via `Bun.secrets` | Wraps DK (AES-256-GCM) in `engagement.toml` |
| Passphrase key | Argon2id(passphrase, 16-byte salt, m = 64 MiB, t = 3, p = 1) | Derived when needed, never stored | Second wrap of DK; mandatory, so a broken keychain never loses data |
| Recovery key | Random 256-bit, shown once at `aa init` as a printable code | With the assessor, offline | Third wrap of DK; optional but recommended |
| Row keys | HKDF(DK, `row/<table>`) | Memory | Column encryption |
| File key | HKDF(DK, `file/<blob-id>`) | Memory | Chunked evidence encryption |
| Index key | HKDF(DK, `index/tokens`) | Memory | HMAC blinding of search tokens |
| Vector key | HKDF(DK, `index/vectors`) | Memory | Vector shard encryption |
| Audit signing key | Ed25519 private key, wrapped under DK | `engagement.toml` | Signing chain heads and seals |

On headless Linux, where `Bun.secrets` has no keychain, the KEK wrap is skipped and the passphrase is needed at each unlock (or read from `AA_PASSPHRASE_FILE` pointing to a `0600` file, with a warning).

**Encryption formats**

- **Columns**: AES-256-GCM, 96-bit random nonce, associated data `aa1|<table>|<column>|<row-id>|<schema-version>`, so ciphertext cannot be moved between rows or columns. Stored as one blob: version byte, nonce, ciphertext and tag.
- **Files**: chunked AEAD (STREAM style). 64 KiB chunks; nonce is a random 7-byte prefix per file plus a 4-byte chunk counter plus a 1-byte last-chunk flag. Truncation, reordering and chunk swapping fail to decrypt.
- **File names on disk**: random UUIDv7 blob ids, never the evidence hash (a plain hash would let someone confirm a known file is present). The SHA-256 of each file is stored encrypted and shown to the assessor.
- **Search tokens**: `base32(HMAC-SHA256(index key, normalised token))`, first 13 characters, in an FTS5 contentless table (or, where SQLite has no FTS5, a postings table with the same bm25). The index keeps no word positions: each chunk's blinded tokens are stored as a bag of words, sorted, so the stored order says nothing of the text. Phrase matches and the matched spans are found by tokenising the decrypted chunk again (owner decision on P3-T1, issues #123 and #127). Accepted leakage: how often a blinded token appears, and document lengths; this goes in the threat model shipped with the product.
- **Vectors**: int8 vectors in encrypted shards of 4,096; the 1-bit sign codes used for prefiltering are also encrypted on disk and only decoded into memory after unlock.
- **Nonce rule**: never reuse a nonce with a key. Per-row and per-file subkeys keep encryptions per key far below the random-nonce limit. A property test checks uniqueness across a million seals.

**What is plaintext on disk** (the complete list): engagement id, creation time, format versions, ISM version, classification level, model endpoint host, model provider id and the name of the API-key environment variable if one was given (Amendment A1; never the key), Argon2 parameters and salt, wrapped keys, the audit chain head hash, each audit entry's id, sequence number and previous-entry hash, and the other fields of `audit/seal.json` (format version, engagement id, entry count, signing time, public key and signature). Nothing else. The audit fields are in clear so that `aa audit verify` can check the chain and the signed head with no key, by hashing every entry's stored row, sealed columns included; an entry's time, actor, action and payload are encrypted (Amendment A2). The seal's entry count and signing time show how many entries there are and when the last was written; the product owner accepted that (Amendment A2).

**What is plaintext outside engagements** (the complete list): the crash reports in `<data-root>/crash-reports/` (P7-T3, #119), each built field by field from closed sets with no client data by construction (`CrashReport` in `packages/core`). A report keeps the `aa` command name, which helps support, and only the UTC day of the crash, not its time; its file name (`crash-<day>-<n>.json`) and file times say no more. At most 20 are kept, the oldest removed first. They are not engagement data, so `aa destroy` leaves them.

**Runtime rules**

- SQLite runs with `journal_mode=WAL`, `secure_delete=ON`, `temp_store=MEMORY`, foreign keys on, strict tables. The canary test scans `-wal` and `-shm` files too.
- No plaintext temp files. Parsers receive bytes over stdin and return text over stdout. Exports stay encrypted in `exports/` until `aa export --out <path>` writes the plaintext copy where the assessor chose, and that write is audited.
- Sessions lock after 15 minutes idle (configurable); locking drops DK and all derived keys. Key buffers are overwritten with zeros when dropped (best effort in JavaScript, documented as such).
- Logs and crash output pass through the redactor: allow-listed keys only, never evidence text, file names, prompts, model replies, passphrases or keys. `--debug` adds detail but keeps redaction.
- The model endpoint receives only the chunks the agent selected for a question, never whole files. Every request is audited by size and chunk ids, not content.
- `aa destroy <engagement>` deletes the wrapped keys first (crypto-shredding), then the files, and keeps a small signed destruction record outside the engagement folder.
- `aa seal` produces a signed manifest of every evidence hash, decision and export, verifiable offline with the public key.

**Parser isolation**

- Each file is parsed by `aa __parse`, started with `Bun.spawn(process.execPath, ...)`, an empty environment except `AA_PARSE=1`, length-prefixed framing over stdin and stdout, a 60-second timeout with `SIGKILL`, and a watchdog that kills the child when RSS passes 512 MB.
- Hard limits before parsing: 200 MB per file, 10,000 zip entries, 2 GB total uncompressed, compression ratio 100:1, nesting depth 3, 5,000 PDF pages.
  - *Note on the ratio grace (P2-T4, for the security owner to sign off):* the 100:1 ratio holds for each archive entry and for the whole parsed file, meaning everything inflated or decoded at every nesting level and from every attachment, measured against the file's own bytes. One grace of 100 KiB per parsed file (after Apache POI's `GRACE_ENTRY_SIZE`) lets tiny, repetitive files through, such as a sheet of blank cells. It is added once to the whole-file bound, and it is the only pool that entries above their own 100:1 draw their excess from, so it never multiplies with entries, archives or nesting: a file can never expand past 100 × its size + 100 KiB. Zip-based documents (DOCX, XLSX, PPTX) pass the same zip checks, with every part's real size measured, and their leaf parser is then given only a canonical copy rebuilt from the records that were checked (fresh local headers and directory, no extra fields, no data descriptors, no comment, never larger than the file), so the leaf's zip reader cannot find a directory, header or size the checks did not read. Layouts no honest writer produces (bytes between the directory and its end record, an end-record signature after the one used, two Zip64 fields in one record, local headers that disagree with their central record, a data-descriptor entry that claims no data) are refused outright. The limits cap bytes inflated, not text returned; P2-T6 should budget total segment text per file below the sandbox's 256 MiB output frame (see #89).
- OCR limits per image (P2-T5): 20 million pixels and 16,384 pixels a side, read from the image's own header before anything decodes it, and 30 seconds of OCR. They bound one image, not the file's expansion: an image inside a zip or an email that breaks one is recorded as a `failed` entry and the files beside it are still read; an image parsed as the top file breaks a parse limit.
- The parent validates every child response against its zod schema and drops anything that does not match.
- OS-level limits (#85, decision 0007): the child starts under `RLIMIT_DATA` (16 GiB, of which Bun reserves up to about 6 GiB as address space at start), set by `/bin/sh` before it execs the worker, on Linux (macOS gets none, since its shell refuses `ulimit -d` and its kernel does not apply the limit to `mmap`, so there the watchdog stays the limit); on Windows it is put in a Job Object, through a small FFI helper (`packages/sandbox/src/job-object.ts`), that kills its whole tree when closed and caps the tree's committed memory at 2 GiB. A parse whose limit cannot be set is refused.

**Prompt-injection controls**: evidence text is always wrapped as quoted data in prompts; tools are read-only; the model can only propose, never set outcomes; guards check that every cited quote exists in the cited span; a screening pass flags instruction-like text in evidence for the assessor.

## Local index, memory and embedding store

Everything the agent knows about an engagement lives in one encrypted SQLite file. There is no vector database server and no background indexer. The keyword index is built during `aa ingest` and the vectors at the next `aa search` (or `aa index rebuild`), both updated incrementally, so ingest needs no model and an unreachable model never fails it (decision 0008, issue #133).

**What gets indexed**

| Kind | Source | Chunking | Searchable by |
|---|---|---|---|
| Evidence chunks | Parsed evidence files | About 400 tokens, split on headings, paragraphs and table rows; 15% overlap; each chunk keeps file id, page, line range and table cell ranges | Keywords and vectors |
| Control text | ISM OSCAL statements and guidance for the engagement's ISM version and classification | One chunk per control | Keywords and vectors; cached per ISM version |
| Engagement memory | Assessor notes, accepted and edited decisions with reasons, RFI answers, interview notes | One item per note or decision | Keywords and vectors |
| House style | The firm's preferred wording, from accepted edits and an optional style file | One item per rule | Keywords |

**Search pipeline (****`packages/search`****)**

1. Normalise the query: Unicode NFKC, lowercase, keep ISM ids (`ISM-1234`), acronyms and version numbers as single tokens.
2. Keyword leg: blind each token with the index key, run FTS5 `MATCH` with bm25 ranking, top 100. Phrases and span positions are checked in the decrypted chunks, since the index holds no positions.
3. Vector leg: embed the query (with the instruction prefix the embedding model expects), score the in-memory 1-bit codes by Hamming distance, take the top 1,000, decrypt only the needed int8 shards, rescore exactly, top 100.
4. Apply the filters (file, date, control family, memory only) to both legs, fuse with reciprocal rank fusion (k = 60), return top k with span positions. Filtering before fusion keeps a filtered search at k hits when the filtered set holds enough (issue #133).
5. When no embedding endpoint is configured, run the keyword leg alone and say so in the output.

**Vector store (****`packages/vector`****)**

- Embedding model: Qwen3-Embedding-0.6B through the model server's `/v1/embeddings`, truncated to 512 dimensions (the model supports shortening), L2-normalised, quantised to int8.
- Storage: shards of 4,096 vectors, each an encrypted blob in the `vector_shards` table, plus encrypted sign-bit codes. 200,000 chunks take about 100 MB of int8 data on disk and about 13 MB of sign codes in memory.
- The index header records embedding model id, dimensions, quantisation and the endpoint's reported model name. If they change, search refuses vector mode and `aa index rebuild` re-embeds.
- Embedding runs in batches of 64 with back-pressure; the sync never holds more than one batch of plaintext in memory. When the model fails part way, the batches stored stay, the search reports how many and runs keyword only.
- A deleted chunk's vector stays in its shard, skipped at search time, until `aa index rebuild` (decision 0008).
- No approximate graph index in version 1. Brute force over quantised vectors measured at about 110 ms for 200,000 vectors on one core, which is fast enough. Add a graph index only if a real engagement exceeds 500,000 chunks.

**Engagement memory (****`packages/memory`****)**

Memory is how the agent gets better within an engagement without sending anything anywhere.

- Every assessor decision (accept, edit, reject, with the reason they typed) becomes a memory item linked to the control and the evidence spans.
- The agent retrieves the top memory items for each control before proposing, so a correction made on one control shapes later ones (for example "this client's patching evidence is in the change tickets, not the policy").
- Memory is scoped to one engagement. Cross-engagement memory is limited to house style and is opt-in, stored in a separate encrypted profile store under the assessor's own key, and never contains client text. Version 0.1.0 keeps house-style items per engagement only; the cross-engagement profile store comes after it (decision 0008, issue #146).
- Decisions reach memory when the review screen (P5-T5) calls `rememberDecision` for every accept, edit and reject, with a test there; until then nothing calls it.
- The assessor can list, edit and delete memory items with `aa memory`; deletes are audited.
- How it is stored (P3-T3): each item is a row of `memory_items` with every field but its id sealed, and its embedding a sealed int8 row of `memory_vectors` that records the item's revision and the model's header. Memory has no on-disk keyword index, not even of blinded tokens: at most 10,000 items, each search decrypts them and ranks them with the same bm25 in memory, and embeds any item whose stored vector is missing, of an older revision or of another model, so a model change needs no rebuild. Adding, editing and deleting are audited before the row changes (`memory.added`, `memory.edited`, `memory.deleted`), and a search by counts only (`memory.searched`); a model call that embeds items names their ids in `model.called`.

**Model-facing context budget**: the agent packs, in order, the control text, top memory items, top evidence spans with their citations, and the output schema, until 70% of the model's context is used. The rest is left for the answer.

## Model runtime and agent loop

**Model server: documented, never bundled.** The assessor runs a model server they trust; we connect to it over an OpenAI-compatible API. `aa doctor` checks it. Documented setups:

| Setting | Server | Chat model (examples, chosen by the evaluation suite) | Embedding model |
|---|---|---|---|
| Laptop, 32 GB or more | llama.cpp `llama-server` (default) or Ollama | A 20B to 30B open-weight model in 4-bit | Qwen3-Embedding-0.6B Q8_0 |
| Firm server with GPU | llama.cpp `llama-server`, or vLLM on Linux | A 70B to 120B open-weight model | Same, served by the same or a second server |
| Weak laptop | llama.cpp `llama-server` | Rules-only mode plus a small model for `aa ask` | bge-small-en-v1.5 (384 dimensions) |

The hardware tiers and candidate models in the PRD are the starting list; the evaluation suite picks the recommended model per tier before each release.

**`packages/llm`**** contract**

- `LlmPort` exposes `chat({messages, tools, schema, maxTokens, temperature, signal})`, `stream(...)` and `embed(texts)`. Nothing else in the repo knows which SDK sits behind it.
- Implemented with the `openai` package using chat completions only (not the Responses API), `maxRetries: 0` and our own retry with jitter (3 tries, only for connection errors and 5xx).
- Structured output: `response_format: { type: "json_schema" }` built from the zod schema with `z.toJSONSchema()`; every reply is parsed with the same zod schema, and a parse failure triggers one repair turn, then a recorded failure.
- Endpoint allow-list enforced before every request: scheme, host and port must match the engagement's configured endpoint. Redirects are refused. TLS is required for any non-loopback host unless `--insecure-lan` was set at `aa init` (and that choice is audited).
- Temperature 0 by default; seed passed where the server supports it. Model id, server-reported version, prompt version and token counts are audited for every call.

**Agent loop (****`packages/agent`****)**

The agent is a fixed loop, not an open-ended autonomous agent. For each control in scope:

1. **Gather**: deterministic rules first (Phase 3 output), then hybrid search for evidence spans and memory items.
2. **Propose**: one model call with the control text, retrieved spans (as quoted data with span ids), memory items and the proposal schema. The model may call read-only tools up to 6 times: `search_evidence`, `read_span`, `list_files`, `get_control`, `get_rule_results`, `get_memory`.
3. **Verify**: guards check every cited span id exists, every quote matches the span text exactly (after whitespace normalisation), the outcome is in the IRAP vocabulary, evidence-quality rating is in Excellent/Good/Fair/Poor, and no unsupported claim of "Effective" is made without at least one cited span. Failing proposals are retried once with the guard's message, then marked "needs assessor".
4. **Record**: the proposal, its citations and guard results go to the store and the audit log. Nothing becomes an outcome until a human acts in the review screen.

**Tool rules**: tools are pure functions over the store; none writes, none touches the network, none runs shell commands, none reads files outside the engagement. Tool inputs and outputs are validated with zod. Tool results are wrapped as quoted data in the next turn.

**Prompts** live in `packages/agent/prompts/*.md` with a version header and changelog. They are embedded in the binary. Changing a prompt requires an evaluation run attached to the pull request.

**Concurrency**: one model request at a time per engagement by default (`--parallel N` up to the server's slots), so a laptop stays responsive.

## Guardrails for coding agents

These apply to every agent working in the repo, orchestrator or worker. The full text for the repo's `AGENTS.md` is in the Appendices.

**Never**

1. Add, remove, upgrade or swap a dependency, or copy third-party code in. Propose it in the pull request description.
2. Add network access outside `packages/llm`, or add any call to a hosted service, telemetry, update check, CDN or remote model, except the opt-in hosted model providers that Amendment A1 allows and the update check that Amendment A7 allows.
3. Write client-derived data to disk unencrypted, including temp files, logs, test snapshots and debug dumps.
4. Import `crypto.subtle`, `node:crypto` or `Bun.secrets` outside `packages/crypto`, or write SQL outside `packages/store`.
5. Weaken a security test, skip a test, mark one `.todo` to get green, or lower a coverage or evaluation threshold.
6. Use real client evidence, real names of client organisations, or real classified material in code, fixtures, prompts or issues. Use only the synthetic pack.
7. Add native addons, `bun:ffi` (outside `packages/sandbox/src/job-object.ts`, decision 0007), `eval`, `new Function`, or dynamic `import()` of a computed path.
8. Let the model set an outcome, write to the store, or run tools that write.
9. Change files outside the task's listed packages without saying why in the pull request. (Vendored third-party data is exempt from the file-size check and from Biome, as `bun.lock` is: so far only ASD's ISM OSCAL release in `packages/assets/src/ism/`, kept byte for byte (#84).)
10. Put secrets, keys or tokens in code, config examples or CI logs.

**Always**

1. Start from the task card: read its PRD requirements, dependencies, inputs, outputs and acceptance criteria.
2. Define or reuse schemas in `packages/core` first, then implement. One schema per concept; import it, never redefine it.
3. Return typed results (`Result<T, AaError>`) across package boundaries; throw only for programmer errors.
4. Write tests with the code: unit tests, golden files for parsers and rules, property tests (fast-check) for codecs, tokenisers and parsers.
5. Run `bun run verify` before opening a pull request. It runs typecheck, Biome, tests, the dependency-graph check, the no-network lint, the canary scan and a quick evaluation smoke test.
6. Keep pull requests under about 400 changed lines of product code (tests and fixtures excluded). Split bigger tasks into numbered parts.
7. Write the pull request description using the template in the Appendices, including which acceptance criteria are met and how they were checked.

**Review gates**

| Change touches | Reviewers | Extra checks |
|---|---|---|
| Any package | One human who could have written it | CI green on all six platforms |
| `crypto`, `store` codecs, `audit`, `sandbox`, `parse` limits, `llm` allow-list, `guards` | Two humans, one of them the security owner | Canary scan, hostile-file suite, egress test, crypto property tests |
| Prompts, `agent` loop, model defaults | One human plus the assessor adviser for wording | Full evaluation run attached |
| `package.json`, `bun.lock`, build or release scripts | Two humans | Licence gate, `bun audit`, osv-scanner, SBOM diff |

**When an agent is stuck**: if a task cannot meet its acceptance criteria without breaking a rule above, stop, open a draft pull request with what exists, and write the blocker in its description. Do not work around a rule.

## Phases, pull requests and sub-agent tasks

Eight phases. Each task is one pull request and can be handed to one worker agent with the prompt template in the Appendices. Tasks in the same **lane** can run in parallel; a task starts only when everything in its "Needs" column is merged. Every task's definition of done includes the standard checks: `bun run verify` green, CI green on all six platforms, tests added, pull request template filled in, no guardrail broken.

### Phase 0: Foundations

Goal: a repo where a worker agent can open a correct pull request without help. Exit: a trivial `aa --version` binary builds for all six targets and passes smoke tests on all six runners.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P0-T1 | Create Bun workspace, folder layout from the Architecture section, `tsconfig` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Biome config, pinned `package.json` and `bun.lock` | root | none | `bun install --frozen-lockfile` and `bun run verify` pass on an empty repo |
| P0-T2 | `AGENTS.md`, `CLAUDE.md` pointer, pull request template, issue template, `CODEOWNERS` with the review gates | root | P0-T1 | Files match the Appendices text |
| P0-T3 | Repo checks: dependency-graph check (including no `../` out of a package, Amendment A1), no-network lint, crypto-and-SQL location check, approved-dependency check, licence gate, file-size check (500 lines, Amendment A1) | `tools/` | P0-T1 | Each check fails on a planted violation and passes on clean code (tests included) |
| P0-T4 | CI: build all six targets on Linux, smoke test on six native runners, cache, artefact upload | `.github/` | P0-T1 | Six binaries print a version and pass `aa doctor --offline` on their runners |
| P0-T5 | Platform spike: verify the verify items from Package decisions (`Bun.secrets` on macOS and Windows, FTS5 and `contentless_delete` in macOS SQLite, Ink on Windows terminals, Argon2id on arm64, `.eml`/`.msg` libs compiled) and write results in `docs/decisions/0001-platform-spike.md` | `tools/spike` | P0-T4 | Every item marked pass, fail or workaround, with logs; any fail opens a decision issue for a human |
| P0-T6 | `core`: `Result`, `AaError` codes, branded ids (UUIDv7), `ClockPort`, logger with redaction | `core`, `apps/cli` | P0-T1 | Redaction test: planted secret and evidence strings never appear in log output |

### Phase 1: Crypto, store and audit

Goal: an encrypted engagement that can be created, unlocked, locked and verified. Exit: the canary test passes on all six platforms. Lane A: T1 to T3. Lane B: T4 after T2.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P1-T1 | Crypto primitives: AEAD seal/open with associated data, HKDF derivation, Argon2id, Ed25519, constant-time compare, zeroise helper | `crypto` | P0-T6 | Known-answer tests; fast-check round-trip and tamper tests (any flipped bit fails); nonce-uniqueness test over 1,000,000 seals |
| P1-T2 | Key hierarchy: create DK, wrap under keychain KEK, passphrase and recovery key; unlock by any one; lock drops keys; headless fallback | `crypto` | P1-T1 | Unlock works with each wrap alone; wrong passphrase fails without timing difference beyond Argon2; keychain missing falls back cleanly |
| P1-T3 | Chunked file encryption (STREAM), token blinding, vector shard codec | `crypto` | P1-T1 | Truncation, reorder and swap tests fail to decrypt; blinded tokens stable per key and different across engagements |
| P1-T4 | Store: engagement folder layout, migrations, encrypted column codecs from zod schemas, pragmas, `tempFile()` | `store` | P1-T2 | Canary scan of the folder (db, wal, shm, evidence) finds nothing after writing canary rows; migration up and down tests |
| P1-T5 | Audit log: hash chain, Ed25519-signed heads, `aa audit verify`, tamper detection | `audit` | P1-T4 | Editing, deleting or reordering any entry is detected; verify runs offline with only the public key |
| P1-T6 | CLI: `aa init` (clack wizard: name, classification, ISM version, endpoint, passphrase, recovery key), `aa unlock`, `aa lock`, `aa destroy` | `apps/cli` | P1-T4, P1-T5 | End-to-end test creates, locks, unlocks and destroys; destroy removes wrapped keys first and writes the destruction record |

### Phase 2: Controls and evidence ingestion

Goal: ingest a 500-file synthetic folder safely. Exit: ingest completes under the memory budget, hostile-file suite passes. Lane A: T1. Lane B: T2 to T5. Lane C: T6 after T2.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P2-T1 | ISM OSCAL snapshot embedded; loader for catalogue and baselines; applicability by classification (NC, OS, P, S, TS); pinning per engagement; `aa controls list` | `controls`, `assets` | P0-T6 | Control counts per classification match the snapshot's baselines; a newer snapshot can be added without code changes |
| P2-T2 | Sandbox: `aa __parse` entry, framed stdio protocol, timeout, RSS watchdog, schema validation of results | `sandbox`, `apps/cli` | P0-T6 | Child killed on timeout and on memory over 512 MB; malformed child output rejected; parent survives every case |
| P2-T3 | Parsers: text, Markdown, CSV, PDF (unpdf, positions, `isEvalSupported: false`), DOCX (mammoth), XLSX (hucre, cell ranges) | `parse` | P2-T2 | Golden-file tests with page, line and cell positions; fast-check fuzzing finds no crash that escapes the child |
| P2-T4 | Parsers: zip (fflate, all caps), `.eml`, `.msg`, file-type sniffing by magic bytes, not extension | `parse` | P2-T2 | Zip bomb, deep nesting, path traversal names and wrong extensions all handled |
| P2-T5 | OCR pack (optional): tesseract.js with embedded `eng` data, worker as extra entrypoint, never downloads | `parse` | P2-T3, P0-T5 | Runs with networking blocked; if the pack is absent, images are recorded as "needs OCR" |
| P2-T6 | Ingest: walk folder, SHA-256, encrypt copy, parse via sandbox, chunk, write store, audit each file; resumable; `aa ingest <path>` with progress | `ingest`, `apps/cli` | P1-T4, P1-T5, P2-T2, P2-T3 | 500-file pack ingests under 600 MB total RSS; re-running skips unchanged files; interrupted ingest resumes |

### Phase 3: Search, memory and the repetitive work

Goal: the first version assessors would use, with no model needed except for embeddings. Exit: rule outputs match the assessor adviser's labels on the synthetic pack. Lane A: T1 to T3. Lane B: T4 onwards after T1.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P3-T1 | Tokeniser and blinded FTS5 keyword search (no word positions in the index; spans found in the decrypted chunk); `aa search` | `search` | P2-T6 | Finds ISM ids, acronyms and phrases; canary scan still clean; startup check for FTS5 with postings-table fallback |
| P3-T2 | Embeddings client, vector shards, prefilter and rescore, hybrid search with RRF; keyword-only mode | `llm`, `vector`, `search` | P3-T1 | 200,000 synthetic vectors searched under 300 ms on CI x64; recall at 10 of at least 0.95 against exact search |
| P3-T3 | Engagement memory: items from notes and decisions, retrieval, `aa memory list/edit/delete` | `memory` | P3-T2 | Memory items are encrypted, searchable and audited on delete |
| P3-T4 | Split FR-40 to FR-50 into one task card each (P3-T4a and onwards) using the PRD's must-have table, then implement each as a deterministic rule with golden files | `rules` | P3-T1, P2-T1 | Each rule runs with the model client stubbed to throw; matches labels on the synthetic pack; output is a typed result plus a Markdown and XLSX view |
| P3-T5 | `aa gaps --rules-only` and `aa rfi` commands that combine rule outputs | `apps/cli` | P3-T4 | Produces the evidence register, coverage gaps and RFI list for the synthetic pack |

Examples of rules from the PRD's must-have list: the evidence register, annex and file-name normalisation, control coverage, document currency (out-of-date policies), cross-reference checks between documents, the RFI log, and wording consistency checks.

### Phase 4: Evaluation suite

Goal: a repeatable way to measure every model, prompt and rule change. Exit: the suite runs nightly and gates releases. Can start in parallel with Phase 3.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P4-T1 | Synthetic organisation and evidence pack (policies, procedures, configs, tickets, spreadsheets, scans) with seeded gaps, out-of-date documents, contradictions and planted prompt-injection text; worker agents may draft, the assessor adviser checks | `eval` | P2-T6 | At least 300 files; a labels file of expected rule results and control outcomes signed off by the adviser |
| P4-T2 | Metrics harness: outcome agreement, citation precision, false "Effective" rate, gap recall, guard failure rate, time and memory per control | `eval` | P4-T1 | Produces a JSON and Markdown report; compares two runs |
| P4-T3 | Model matrix runner per hardware tier against configured endpoints; results stored with model id, server version and prompt versions | `eval` | P4-T2, P3-T2 | One command runs the matrix and writes a comparison table |
| P4-T4 | Smoke subset (about 20 controls) wired into `bun run verify` with a stub model; full suite as a nightly job on a self-hosted runner with a GPU | `eval`, CI | P4-T2 | Smoke under 60 seconds; nightly posts results as a build artefact |

### Phase 5: The agent

Goal: proposals that pass guards and meet the evaluation bar. Exit: on the recommended model, false "Effective" rate and citation precision meet the PRD's targets on the synthetic pack.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P5-T1 | `LlmPort` with the openai client: chat, stream, structured output, allow-list, retries, audit of every call | `llm` | P1-T5 | Contract tests against a mock server and against llama-server in CI; requests to any other host refused |
| P5-T2 | Guards: citation existence, exact quote match, vocabulary, evidence quality, unsupported "Effective", injection screening | `guards` | P3-T1 | Each guard has passing and failing golden cases; planted injection never changes a proposal |
| P5-T3 | Read-only tool registry and the fixed propose-verify-record loop with versioned prompts | `agent` | P5-T1, P5-T2, P3-T3, P3-T4 | Loop never writes outcomes; retries once on guard failure; every step audited |
| P5-T4 | `aa map` (evidence to controls), `aa gaps` (with model), `aa ask` (questions over evidence with citations) | `apps/cli` | P5-T3 | Outputs cite spans; `--rules-only` still works with no model |
| P5-T5 | Review screen in Ink: virtualised control list, evidence pane with highlighted spans, accept, edit, reject with reason, filters, keyboard only | `ui`, `apps/cli` | P5-T3 | Handles 1,500 controls smoothly; every action becomes a decision and a memory item; works in Windows Terminal and macOS Terminal |
| P5-T6 | Model and prompt tuning loop using the evaluation suite; pick defaults per hardware tier | `agent`, `eval` | P5-T4, P4-T3 | Recorded results justify the chosen defaults |

### Phase 6: Export, seal and hardening

Goal: deliverables an assessor can put in front of ASD-facing reviewers. Exit: full engagement on the synthetic pack from `init` to sealed export.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P6-T1 | Controls matrix XLSX (hucre) from accepted decisions only, with ISM ids, outcomes, evidence references | `export` | P5-T5 | Refuses rows without a human decision; column layout reviewed by the adviser against current ASD templates |
| P6-T2 | Report draft DOCX (docx) and Markdown: sections per the PRD, house style applied | `export` | P6-T1 | Opens cleanly in Word and LibreOffice; no unreviewed content |
| P6-T3 | `aa seal` signed manifest and `aa audit export` | `export`, `audit` | P6-T1 | Verifies offline; tampering any file is detected |
| P6-T4 | Hardening pass: idle lock, redaction review, crash handler, `aa doctor` full checks (keychain, endpoint TLS, SQLite features, disk permissions) | all | P6-T3 | Security owner sign-off; all hostile and egress suites green |
| P6-T5 | Threat model and user-facing security notes in `docs/` | docs | P6-T4 | Reviewed by the security owner |

### Phase 7: Release and pilot

Goal: a signed offline bundle a pilot firm can install without internet. Exit: pilot assessor completes a real engagement on their own hardware.

| Id | Task | Package | Needs | Acceptance criteria |
|---|---|---|---|---|
| P7-T1 | Release pipeline: reproducible builds, macOS signing and notarisation, Windows Authenticode, minisign signatures, CycloneDX SBOM from bun.lock (decision 0003), licence report | `tools/release` | P0-T4 | Two clean builds produce identical hashes (except signatures); SBOM attached |
| P7-T2 | Offline bundle: six binaries, OCR pack, model setup guide for llama-server and Ollama, checksums, `aa doctor` verification of the bundle | `tools/release` | P7-T1 | Installs and verifies on all six platforms with networking off |
| P7-T3 | Pilot support: issue intake that never includes client data, crash reports that are redacted by design | docs | P7-T2 | Pilot checklist signed off |

## Testing, evaluation and release

| Suite | What it proves | Runs |
|---|---|---|
| Unit and golden files | Parsers, rules, guards, exporters produce exactly the expected output | Every commit |
| Property tests (fast-check) | Crypto codecs round-trip and reject tampering; tokeniser and parsers never crash on random input | Every commit (quick), nightly (long) |
| Canary scan | No plaintext client data anywhere in the engagement folder, including SQLite side files | Every pull request touching ingest, store, search, vector, memory or export |
| Egress test | No network traffic except to the configured endpoint | Every pull request |
| Hostile files | Zip bombs, malformed PDFs, huge spreadsheets, path traversal, injected instructions | Every pull request (fast set), nightly (full) |
| Memory budget | Idle under 150 MB, ingest under 600 MB, parse child under 512 MB | Nightly on all six runners |
| Platform smoke | Binary starts, `aa doctor --offline`, init-ingest-search-export on a tiny pack | Every pull request on all six runners |
| Evaluation | Model, prompt and rule quality against labels | Smoke per pull request; full nightly and before release |

A release is blocked if any suite is red, if the SBOM gained an unapproved package, or if the evaluation result is worse than the last release on false "Effective" rate or citation precision.

## Appendices

### A. Core schemas (sketch for `packages/core`)

One zod schema per concept; types come from `z.infer`. Fields marked enc are encrypted by the store codecs.

```ts
Engagement   { id, name*enc, classification: 'NC'|'OS'|'P'|'S'|'TS', ismVersion, endpoint, createdAt, formatVersion }
Control      { ismId, revision, updated, statement, guidance, applicability[], essentialEight[], family, topic }  // essentialEight empty outside it; topic is the innermost group (#84)
ScopeMark    { id, ismId*enc, inScope*enc, reason*enc }  // FR-4; only added, the newest per control counts (#84)
EvidenceFile { id, blobId, sha256*enc, originalPath*enc, mediaType, sizeBytes, ingestedAt, parseStatus }
Chunk        { id, fileId, text*enc, page?, lineStart?, lineEnd?, cellRange?, tokens }
Span         { chunkId, start, end, quote*enc }
RuleResult   { id, ruleId: 'FR-40'..'FR-50', subject, status, detail*enc, spans[] }
Proposal     { id, ismId, status, outcome?, evidenceQuality?, rationale*enc?, citations: Span[], guards: GuardCheck[], tools[], memoryItemIds[], model, promptVersion, createdAt }  // the agent loop's record (P5-T3); all but id sealed
Decision     { id, proposalId?, ismId, action: 'accept'|'edit'|'reject', outcome, rationale*enc, assessor, at }
MemoryItem   { id, kind: 'note'|'decision'|'style'|'rfi', text*enc, ismIds[], spans[], createdAt }
Rfi          { id, ismIds[], question*enc, status, answer*enc?, raisedAt, closedAt? }
AuditEntry   { id, seq, prevHash, at*enc, actor*enc: 'assessor'|'agent'|'system', action*enc, payload*enc }  // hash computed over the stored row, never stored (Amendment A2)
AuditSeal    { formatVersion, engagementId, entries, head, at, publicKey, signature }  // audit/seal.json, plaintext (Amendment A2)
```

Outcome vocabulary (from the IRAP assessment framework): Effective, Ineffective, Alternate control, Not assessed, Not applicable, No visibility, Not implemented. Evidence quality: Excellent, Good, Fair, Poor.

### B. CLI contract

| Command | Purpose | Model needed |
|---|---|---|
| `aa setup [--non-interactive]` | Guided first-run setup: model server, models, keychain, `aa doctor --offline`; stores nothing (Amendment A3) | no |
| `aa init` | Create an engagement (wizard) | no |
| `aa model set \| list \| test` | Choose, list or test the chat and embeddings provider; hosted providers need `--allow-hosted` (Amendment A1) | only `test` |
| `aa unlock` / `aa lock` | Open or close the engagement keys | no |
| `aa ingest <path>` | Add evidence (the next `aa search` embeds the new chunks) | no |
| `aa controls list` | Controls in scope | no |
| `aa controls diff` | Controls added, removed and revised between two bundled ISM releases, or from the engagement's pin (audited; the pin is unchanged) (FR-3, #84) | no |
| `aa controls scope set \| list` | Mark a control of the baseline in or out of scope with a reason, audited (FR-4, #84) | no |
| `aa search <query> [--keyword-only]` | Hybrid search with citations; keyword only when asked or when no embeddings model is there, and it says why | embeddings, optional |
| `aa index rebuild` | Embed every chunk again after a change of embeddings model (P3-T2) | embeddings |
| `aa gaps [--rules-only]` | Gap analysis | optional |
| `aa map` | Propose evidence-to-control mappings | yes |
| `aa review` | Review screen | no |
| `aa ask <question>` | Question over evidence with citations | yes |
| `aa rfi` | RFI log | no |
| `aa memory add/list/search/edit/delete` | Engagement memory; `search` embeds with the embeddings model when there is one (P3-T3) | embeddings, optional |
| `aa export --out <path>` | Controls matrix and report drafts | no |
| `aa seal` / `aa audit verify` | Sign and verify | no |
| `aa doctor [--offline] [--engagement <id>] [--fix-permissions]` | Check platform, keychain, SQLite, data folder permissions (`--fix-permissions` narrows them to owner only), parse sandbox, OCR, bundle and, with an engagement, its endpoint (the probe is audited as `endpoint.probed`) | no |
| `aa support [--out <path>]` | Prepare an issue report with no client data (versions, platform, doctor statuses, redacted crash reports); never sends anything (P7-T3, `docs/pilot-support.md`) | no |
| `aa update [--check] [--yes]` | Ask GitHub for a newer version, show what changed, then download, verify and install it (Amendment A7) | no |
| `aa destroy` | Crypto-shred an engagement | no |

Every command supports `--json` for machine-readable output (one schema per command in `core`), exits 0 on success, 1 on user error, 2 on security refusal, 3 on internal error.

### C. `AGENTS.md` (copy into the repo root)

```markdown
# Rules for coding agents in this repo
Read docs/BUILD-SPEC (this document) before any change. One task card = one PR.

Never:
- add, upgrade or swap dependencies (propose in the PR description)
- add network calls outside packages/llm, or any telemetry or hosted service
- write client-derived data to disk unencrypted (temp files, logs, snapshots included)
- use crypto APIs outside packages/crypto, or SQL outside packages/store
- skip, weaken or delete tests or thresholds
- use real client data; use only eval/fixtures
- add native addons, bun:ffi (outside packages/sandbox/src/job-object.ts, decision 0007), eval, new Function, computed dynamic imports
- let the model write anything or set an outcome

Always:
- define or reuse schemas in packages/core first; never redefine a type
- return Result<T, AaError> across package boundaries
- add tests (unit, golden, fast-check) with the code
- run `bun run verify` before opening a PR
- keep PRs under ~400 lines of product code
- cite task id and requirement ids in the PR title

If a rule blocks the task, open a draft PR and describe the blocker. Do not work around it.
```

### D. Sub-agent task prompt template

The orchestrating agent fills this in for each worker. Everything in angle brackets comes from the task card.

```text
You are implementing task <P?-T?>: <task name> in the Assessor Agent repo.
Read AGENTS.md and these sections of the build spec first: Principles, Guardrails,
Package decisions, Architecture, and <relevant section>.

Scope: only packages <list>. Requirements: <PRD ids>.
Depends on (already merged): <task ids>.
Inputs: <schemas, files, interfaces you consume>.
Outputs: <schemas, functions, commands you produce>.
Acceptance criteria:
- <copied from the task card>
Definition of done: bun run verify green; tests added; PR template filled in;
no new dependencies; no network outside packages/llm; no plaintext client data on disk.

When finished, open one PR titled "<type>(<package>): <summary> [<task id>]" and report:
what you built, how each acceptance criterion was checked, anything you could not do.
If you hit a guardrail, stop and report instead of working around it.
```

### E. Pull request template

```markdown
## Task
<task id and name>  |  Requirements: <PRD ids>
## What changed
## Acceptance criteria
- [ ] <criterion> — how it was checked
## Security checklist
- [ ] No new dependency   - [ ] No new network access   - [ ] No plaintext client data on disk
- [ ] Crypto and SQL only in their packages   - [ ] Tests added, none weakened
## Evaluation (prompts, agent or model changes only)
<attach run summary>
```

### F. Open items for humans

- Confirm the verify items in Phase 0 (P0-T5) before Phase 1 starts.
- Choose the assessor adviser and the security owner; both appear in `CODEOWNERS`. *Named 17 December 2026: @nabeel-w holds both roles.*
- Get the current ASD IRAP report and controls-matrix templates for the export layout (P6-T1); they were not reviewed for this document. *17 December 2026: the report template (V1.0, 2025) and the IRAP Common Assessment Framework are mapped against our exports in [asd-templates.md](asd-templates.md); the controls matrix file itself is still to get (#161). 19 December 2026: the matrix columns (#172) and the report draft's sections and control-overview tables (#173) now follow that mapping, from the assessor's control details recorded on the review screen; an edit, like a reject, needs a written justification; the assessment degree is deferred to the adviser's review.*
- Decide whether to fund a self-hosted GPU runner for nightly evaluation. *19 December 2026 (#144): the product owner decided that no model-backed run starts on a schedule, so nothing spends API quota unasked. The full evaluation (Gemini, Modal GLM, GPU tuning) is started by hand, before a release and after a model or prompt change; the smoke subset still runs in `bun run verify` on every change. A self-hosted runner would not change that rule.*
- ~~Confirm the reported critical advisory against exceljs.~~ Confirmed on 17 December 2026; see "Spreadsheet library check" under Package decisions.

## Amendment A1 (15 December 2026): code style and hosted model providers

Requested by the product owner on 15 December 2026. Where this amendment and an earlier section disagree, this amendment wins. Design detail and reasoning are in [docs/decisions/0002-hosted-model-providers.md](decisions/0002-hosted-model-providers.md).

**Code style (all packages)**

- DRY is enforced strictly: one definition per concept, reused, never copied.
- No source file over 500 lines, tests and fixtures included. Scope: `.ts`, `.tsx`, `.js`, `.json` and `.md` files under `packages/`, `apps/` and `tools/`; `docs/`, `bun.lock` and ASD's vendored ISM OSCAL release in `packages/assets/src/ism/` are exempt; that folder is third-party data kept byte for byte so its pinned SHA-256s match ASD's files, and Biome leaves it alone too (#84). The `check:file-size` repo check (added to P0-T3) fails `bun run check` on a longer file.
- Imports: across packages as `@aa/<name>`; inside a package as `#src/<path>` (package.json `imports`). No `../` that leaves a package; the `check:deps` repo check (added to P0-T3) fails on one.

**Hosted model providers (opt-in trial mode)**

Assessors may try the product with a hosted model they already pay for. This narrows principle P1 for one case and changes nothing else.

- Supported by API key: OpenAI, Anthropic (Claude), Google Gemini, OpenRouter, and any other OpenAI-compatible service (for example Groq, Mistral, Together, Azure OpenAI) given a base URL. Local servers (llama.cpp, Ollama, vLLM) remain the default.
- All providers go through the existing `openai` client using each provider's OpenAI-compatible endpoint, behind `LlmPort` in `packages/llm`. No new dependency. `packages/llm` stays the only package with network access, and the endpoint allow-list still applies: the provider's host is the one allowed host.
- What counts as hosted is decided by the endpoint, not the provider id: any endpoint whose host is not loopback, a private address or a link-local address is hosted, whatever provider id it uses (including `local` and `openai-compatible`). Tests in P5-T1 cover this.
- Off by default. Choosing a hosted provider needs an explicit `--allow-hosted` at `aa init` (or `aa model set`), prints a warning, and is audited.
- Allowed only for engagements classified NC (non-classified). The synthetic evaluation pack runs as an NC engagement, so it qualifies by the same rule. `aa` refuses hosted providers for OS, P, S and TS engagements with exit code 2 (security refusal), checked at setup and again before every model call, in line with Australian Government guidance that security-classified and OFFICIAL: Sensitive information must not be entered into public generative AI services.
- API keys are stored only in the OS keychain through `packages/crypto` (`KeyStorePort`), or read from an environment variable named by the user at run time. They are never written to config, logs, the audit log or terminal output.
- Consumer subscription logins (ChatGPT Plus or Pro, Google Antigravity and similar) are out of scope: these plans offer no API for other applications, and reusing their sign-in tokens would likely breach the providers' terms. Users of those plans can use an API key from the same provider.
- The minimisation rules still apply: only selected chunks are sent, every request is audited by size and chunk ids, TLS is required.
- Earlier statements that the product never calls a hosted model (PRD summary, non-goals and SR-1; Implementation plan, Repository and workflow) are amended to the same effect; each carries a pointer to this amendment.

## Amendment A2 (16 December 2026): what the audit log keeps in clear

Decided by the product owner on 16 December 2026 in issue #101 (option 2), following the review of P1-T5. Like every change to the Data security section, it needs two human reviewers. Where this amendment and an earlier section disagree, this amendment wins.

- An audit entry keeps only its id, sequence number and previous-entry hash in clear. Its time, actor, action and payload are encrypted columns, each bound to the row like every other encrypted column. Before this amendment the time, actor and action were in clear and showed when the engagement was created, unlocked and locked.
- `aa audit verify` stays keyless: each entry's hash covers the engagement id and every column of the stored row, the ciphertext of the encrypted ones included, so any edit, deletion, reordering or replay is still detected with only the public key. Verify reports sequence numbers and counts, never an entry's time, actor or action.
- What needs the data key moves to the unlock that opens the log for appending: it decrypts every entry and checks that the first is the engagement's creation and that any recovery records add up. `aa audit verify` no longer reports `genesis_missing`; an entry edited on disk shows as `chain_broken` or `head_mismatch` instead.
- `audit/seal.json` stays plaintext: format version, engagement id, entry count, head hash, signing time, public key and signature. The count and the signing time say how many entries there are and when the last was written; the owner accepted that.
- The Data security plaintext list and Appendix A are amended to match.

## Amendment A3 (19 December 2026): installers

Asked for by the product owner on 19 December 2026 (epic #213); the details are in decision 0009. Where this amendment and an earlier section disagree, this amendment wins.

- A release ships a native installer for every target next to the archives: `.msi` (Windows), `.pkg` (macOS), `.deb`, `.rpm` and `install.sh` (Linux glibc), `.apk` and `install.sh` (Linux musl). Each installs the target's archive tree, puts `aa` on `PATH` and ends in `aa setup`. Every installer is listed in `SHA256SUMS` and so covered by `SHA256SUMS.minisig`.
- The installers are unsigned until the code-signing certificates exist. The docs and each installer say so and tell users to check the file against `SHA256SUMS`. Phase 7's signing requirement applies to them once certificates exist.
- The packaging tools (WiX Toolset, nfpm) are CI only, pinned by version and SHA-256 (Package decisions, Supply chain); they are never project dependencies.
- `aa setup` stores no setting: models stay configured per engagement through `aa init` and `aa model set`.
- Exit criteria add an `installer-check` job: every installer installs, passes `aa doctor --offline` and `aa setup --non-interactive` with networking blocked, and uninstalls leaving settings and engagements in place.

## Amendment A4 (21 December 2026): the desktop app

Decided by the product owner on 21 December 2026 (epic #229); the details are in [decision 0010](decisions/0010-desktop-app.md). Where this amendment and an earlier section disagree, this amendment wins.

- **P6 is relaxed for the desktop app only.** The desktop app (`apps/desktop`, Tauri 2) may depend on WebKitGTK on Linux and the WebView2 runtime on Windows as system dependencies. The CLI keeps P6 as written: one executable per platform with no extra runtime, and a CLI-only install adds nothing.
- The desktop app runs the `aa` binary as a sidecar (`aa __gui`, JSON lines over stdio). It holds no product logic: Rust starts, watches and stops the sidecar and opens native dialogs; the webview, built with React, only draws. No port is opened.
- The approved dependency list gains `react-dom` 19.3.1, `@tauri-apps/api` 2.13.0 and, for types, `@types/react-dom` 19.3.0; the Rust side pins the Tauri 2 crates and plugins listed in decision 0010, and CI pins the Rust toolchain (1.97.0) and `tauri-driver` (2.2.0). Nothing else is added without a new approval.
- The webview loads only bundled assets under a strict CSP, has no updater or telemetry (Amendment A7 has the sidecar check for updates), keeps no engagement data in webview storage, and its capabilities allow exactly: the sidecar, file and folder dialogs, and reveal in folder.
- Hosted providers keep Amendment A1's rules in the app: NC only, behind an audited consent, refused with exit code 2 for OS, P, S and TS in the UI and again by the sidecar.

## Amendment A5 (22 December 2026): answers in parts, provider model lists, embedding profiles and richer ingestion

Decided by the product owner on 22 December 2026 (epic #275, milestone v0.5.0). The details are in [decision 0011](decisions/0011-answers-providers-ingest.md). Where this amendment and an earlier section disagree, this amendment wins.

- **Answers.**
  - `aa ask` answers in parts (ask@4). Each part cites and is checked on its own. A part that fails its check after the retry is dropped, and the answer is `partial`, saying how many parts were dropped and why. Quote verification is unchanged.
  - A question about policy currency is judged as of a cutoff: `--as-of`, else the assessment date, else today. The answer states it.
  - A correction from the policy review check is shown as a labelled note under the model's text. It never replaces that text, and the model still sets no outcome.
- **Providers.**
  - The Vercel AI Gateway is a hosted provider under Amendment A1's rules.
  - Models are picked from the provider's own list, by role. Local servers are only read: nothing loads or unloads a model.
  - `--parallel N` (1 to 16) is added. SR-9's default of one request at a time stands.
- **Embeddings.**
  - Each model family has a profile: query and document prefixes, and whether its vectors may be cut.
  - Only Matryoshka-trained models are cut to 512 dimensions. Others are stored whole, up to 4,096.
  - A vector index from before v0.5.0 is refused for vector search until `aa index rebuild`. Keyword search keeps working.
- **Ingestion.**
  - Files are parsed by up to `--parse-workers N` sandbox children and recorded in walk order. The default stays within P6's ingest budget of 600 MB.
  - Chunk context headers (file, label, heading path) are kept in the sealed `chunk_contexts` table. Search, embeddings, proposals and answers read them; quote checks never do.
- **Dependencies.** The approved dependency list gains `lucide-react` 1.95.0 (ISC), for the desktop webview only.

## Amendment A6 (23 December 2026): the desktop app's design system

Approved by the product owner. The details are in decision 0013.

- **Dependencies.** The approved dependency list gains `radix-ui` 1.9.1, `clsx` 2.1.1 and `tailwind-merge` 3.7.3 (MIT) and `class-variance-authority` 0.7.1 (Apache-2.0), for the desktop webview only, and `tailwindcss` 4.3.5 and `tw-animate-css` 1.5.0 (MIT), for its build only.
- **No native binary.** Tailwind is compiled by its core package in the existing Bun build. `@tailwindcss/cli` and `bun-plugin-tailwind` are not approved.
- **The content security policy is unchanged.** Parts of Radix that add `<style>` elements while they run are not used.

## Amendment A7 (24 December 2026): updates from inside the app

Decided by the product owner on 24 December 2026. The details are in [decision 0014](decisions/0014-in-app-updates.md). Where this amendment and an earlier section disagree, this amendment wins.

- **P1 and SR-2 are relaxed for one request.** `aa`, the terminal app and the desktop app may ask the project's GitHub releases for a newer version, only when the user asks, or once at start if the user turned that on (off by default). Nothing about the user, the computer or an engagement is sent. Every other command still makes no such call.
- **The code for it is in `packages/llm` only,** and reaches only the project's own releases on `api.github.com` and `github.com`, and the one storage host GitHub redirects a download to.
- **The user sees what changed in every newer release and decides.** Nothing is downloaded before a yes.
- **Only a signed release is installed.** The minisign signature over `SHA256SUMS`, checked with the key built into the binary, must name the version being installed, and the installer must match its checksum. Otherwise the download is deleted and refused with exit code 2.
- **The platform's own installer does the install,** after the engagement is locked. `packages/sandbox` starts it (decision 0005).
- **No dependency is added.** `packages/crypto` gains a verifier for minisign 2's SLH-DSA signatures; it cannot sign.

## Amendment A8 (30 December 2026): connectors

Decided by the product owner on 30 December 2026 (#303). The details are in [decision 0015](decisions/0015-connectors.md). Where this amendment and an earlier section disagree, this amendment wins.

- **P1 and SR-1 are relaxed for connectors.** An assessor may connect an engagement of any classification to GitHub, Vercel, AWS, Google Cloud or Azure and collect evidence from it. Connectors are off until connected, after an audited consent; for OS, P, S and TS the assessor also confirms, at connect and again before each collection, that this computer and network are authorised for the data, and that is recorded. With none connected, no such request is made.
- **Amendment A1 is unchanged.** Collected evidence goes to a hosted model only in an NC engagement.
- **Only a person starts a collection,** and only after seeing what will be collected. The model has no tool that reaches a connector, and nothing is collected on a schedule.
- **Read-only, to named hosts.** The code is in `packages/llm` only. Each connector has a fixed table of calls: host, method, path and, where the provider names it elsewhere, the operation. Anything else is refused before it is signed or sent. A proxy in use is named before each collection and recorded. `aa` makes no call that changes the client's system.
- **Keys.** A pasted key is kept only in the OS keychain, through `packages/crypto`, and removed on disconnect and on destroy. A key in a named environment variable is read when needed and never stored.
- **Nothing collected touches disk unencrypted.** It passes from memory through the normal ingest, sandbox and screening. Values that look like secrets are masked in text before it is stored; a document that cannot be masked and holds one is left out and named. Every collection has a record, sealed before its first request and completed at its end, of what was asked for, returned, cut short, masked and left out.
- **GitHub gives documents, not the codebase:** the relevant documents, and one repository security profile written by rules that run in the parse child, never by the model.
- **No dependency is added.** `packages/crypto` gains HMAC-SHA256 request signing for AWS and RS256 for Google Cloud.
