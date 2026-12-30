# Assessor Agent

**A local-first command-line assistant for IRAP assessors.** Assessor Agent (`aa`) reads the evidence an assessed organisation hands over, maps it to ISM controls, finds the gaps and drafts the controls matrix, all against a model the assessor runs on hardware they trust. Every byte of client evidence is encrypted at rest, none of it goes anywhere except the model endpoint the assessor configures, and the assessor decides every outcome.

> **Status: early releases (0.x), under active development.** Installers for every platform are on the [releases page](https://github.com/uprez-net/assessor-agent/releases/latest), unsigned for now; [`changelog/`](changelog) says what each release changed. The build follows [`docs/BUILD-SPEC.md`](docs/BUILD-SPEC.md), and what comes next is in the [issues](https://github.com/uprez-net/assessor-agent/issues).
>
> **New here?** [An assessment, step by step](docs/desktop.md#an-assessment-step-by-step) goes from install to a sealed pack on synthetic evidence.

## Why

An IRAP assessment is mostly careful document work: building an evidence register, lining up the client's SSP annex against the ISM baseline, following cross-references, chasing what is missing and checking hundreds of controls one at a time. General AI tools don't fit, because the evidence is often OFFICIAL: Sensitive or PROTECTED and cannot go to a hosted service, and because they keep no audit trail an assessor could defend to ASD.

Assessor Agent takes on the repetitive, rule-following work deterministically, uses a local model only where reading and judgment help, and leaves every decision with the assessor.

## Principles

| | Principle | In practice |
|---|---|---|
| P1 | Local first | Works with no internet. The only network peers are the model endpoint you configure and, for the update checks you ask for or turn on, GitHub. No telemetry. |
| P2 | Encrypted at rest, always | Evidence copies, extracted text, file names, search tokens, vectors, proposals and audit payloads are all encrypted (AES-256-GCM). There is no plaintext mode. |
| P3 | Data security over features | Hostile files are parsed in a separate killable process; the model only gets read-only tools; secrets never reach logs. |
| P4 | Human decides | The model proposes. Only an assessor's action creates an outcome, and nothing unreviewed is exported. |
| P5 | Deterministic before generative | Registers, coverage, currency, cross-references and lint run as rules, with no model needed. |
| P6 | Lightweight | One executable per platform. No Docker, no database server, no Python, no daemon. |
| P7 | One source of truth | One zod schema per concept drives types, storage, model output, CLI output and exports. |
| P8 | Verifiable | Every action goes into a hash-chained, signed audit log; releases are reproducible and signed. |

## What it does

| Command | Purpose | Model needed |
|---|---|---|
| Desktop app (optional) | The same engine in a window: every screen and every command, keyboard first, light, dark and high contrast ([guide](docs/desktop.md)) | for questions |
| `aa` / `aa tui` | The interactive app: unlock once, ask questions, run every command, choose models and change settings from one screen ([guide](docs/tui.md)) | for questions |
| `aa init` | Create an engagement (classification, ISM release, model endpoint, keys) | no |
| `aa ingest <path>` | Hash, encrypt, parse and index evidence | embeddings only |
| `aa controls list` | Controls in scope for the engagement's classification | no |
| `aa search <query>` | Hybrid keyword and semantic search with citations | optional |
| `aa gaps --rules-only` | Evidence register, coverage gaps, currency, cross-references | no |
| `aa map` / `aa ask` | Proposed outcomes and answers with verified evidence quotes and source locations | yes |
| `aa review` | Keyboard-driven review screen: accept, edit or reject each proposal, with a justification for each edit and reject; `d` records a control's implementation, responsibility, assessment methods and remediation | no |
| `aa rfi` | RFI log and chase list | no |
| `aa export --out <path>` | Controls matrix (XLSX, with a sheet in ASD's SSP annex columns) and report drafts (DOCX, Markdown); `--degree` states the assessment's degree | no |
| `aa seal` / `aa audit verify` | Sign the engagement and verify it offline | no |
| `aa doctor` | Check the bundle, platform, keychain, SQLite, folder permissions and model endpoint | no |
| `aa support` | Prepare an issue report with no client data; nothing is sent | no |
| `aa destroy` | Crypto-shred an engagement | no |

Every command supports `--json` and stable exit codes (0 success, 1 user error, 2 security refusal, 3 internal error).

For a policy review, use `aa ask --as-of YYYY-MM-DD "<question>"` or name the cutoff in the question. Ask reports when the retrieved evidence is insufficient and explains when a draft is withheld. With `--json`, use `sourceLocation` for source coordinates and `span` for offsets within a chunk.

## Platforms

One binary per target, built with `bun build --compile`: Linux x64 and arm64 (plus musl), macOS x64 and arm64, Windows x64 and arm64.

## Install

From v0.2.1 each release has an installer for every platform: download one file, run it, and it
puts `aa` on your `PATH` and opens `aa setup`. See [docs/install.md](docs/install.md).

Each installer can also install the optional desktop app (Windows x64, macOS, glibc Linux x64),
which runs the same `aa`; it is off unless you choose it. See [docs/desktop.md](docs/desktop.md).
On Debian, Ubuntu, Fedora and RHEL it is a second package,
`assessor-agent-desktop-<version>-linux-x64.deb` / `.rpm`, installed beside the CLI's.

> The installers are **unsigned and unverified** for now: there are no code-signing certificates
> yet, so Windows and macOS warn that the publisher cannot be verified. Check the file against the
> release's `SHA256SUMS` before you run it, or use an archive as below.

| Platform | Download |
|---|---|
| Windows x64 / arm64 | `assessor-agent-<version>-windows-x64.msi` / `-windows-arm64.msi` |
| macOS Apple silicon / Intel | `assessor-agent-<version>-darwin-arm64.pkg` / `-darwin-x64.pkg` |
| Debian, Ubuntu (x64 / arm64) | `assessor-agent-<version>-linux-x64.deb` / `-linux-arm64.deb` |
| Fedora, RHEL (x64 / arm64) | `assessor-agent-<version>-linux-x64.rpm` / `-linux-arm64.rpm` |
| Any glibc Linux, no root (x64 / arm64) | `assessor-agent-<version>-linux-x64-install.sh` / `-linux-arm64-install.sh` |
| Alpine (x64 / arm64) | `assessor-agent-<version>-linux-x64-musl.apk` / `-linux-arm64-musl.apk`, or the `-musl-install.sh` |

### Archives

Or install by hand from an archive; there is nothing to clone or build. Each
release on the [releases page](https://github.com/uprez-net/assessor-agent/releases/latest) has one
archive per platform, `assessor-agent-<version>-<target>.tar.gz`, holding the binary, a
`SHA256SUMS` file and `INSTALL.md`, the full install guide (also for machines with no network).

| Target | Platform |
|---|---|
| `bun-linux-x64` / `bun-linux-arm64` | Linux, glibc (add `-musl` for Alpine) |
| `bun-darwin-arm64` / `bun-darwin-x64` | macOS, Apple silicon / Intel |
| `bun-windows-x64` / `bun-windows-arm64` | Windows |

Linux and macOS (on macOS use `shasum -a 256 --check` in place of `sha256sum --check --strict`):

```sh
TARGET=bun-linux-x64   # your platform, from the table above
REPO=uprez-net/assessor-agent
VERSION=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p')
curl -fLO "https://github.com/$REPO/releases/download/v$VERSION/assessor-agent-$VERSION-$TARGET.tar.gz"
mkdir -p ~/.local/opt/assessor-agent
tar -xzf "assessor-agent-$VERSION-$TARGET.tar.gz" -C ~/.local/opt/assessor-agent
(cd ~/.local/opt/assessor-agent && grep " $TARGET/" SHA256SUMS | sha256sum --check --strict)
echo "export PATH=\"\$HOME/.local/opt/assessor-agent/$TARGET:\$PATH\"" >> ~/.profile   # ~/.zprofile on macOS
```

Windows (PowerShell):

```powershell
$target = "bun-windows-x64"   # bun-windows-arm64 on ARM64
$repo = "uprez-net/assessor-agent"
$version = (Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest").tag_name.TrimStart("v")
$archive = "assessor-agent-$version-$target.tar.gz"
Invoke-WebRequest "https://github.com/$repo/releases/download/v$version/$archive" -OutFile $archive
$dest = Join-Path $env:LOCALAPPDATA "Programs\assessor-agent"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
tar -xzf $archive -C $dest
Get-ChildItem -Recurse $dest | Unblock-File
[Environment]::SetEnvironmentVariable("Path", (Join-Path $dest $target) + ";" + [Environment]::GetEnvironmentVariable("Path", "User"), "User")
```

Open a new terminal, then check the install with `aa --version` and `aa doctor --offline`. Run
`aa` to open the interactive app, or `aa --help` for the commands. To upgrade, run the same
steps again. Keep the binary's folder next to `SHA256SUMS`, as the archive unpacks it: `aa doctor`
checks the binary against that file. `INSTALL.md` in the archive covers checking a signed
release's signature and the macOS and Windows details.

## Model server

Assessor Agent does not bundle a model. It talks to an OpenAI-compatible server you trust, such as [llama.cpp](https://github.com/ggml-org/llama.cpp)'s `llama-server` (default), Ollama, or vLLM on a GPU server. Embeddings use Qwen3-Embedding-0.6B through the same server.

**Trying it with a hosted model.** For a quick trial on non-classified work, `aa` will also accept an API key for OpenAI, Anthropic (Claude), Google Gemini, OpenRouter or another OpenAI-compatible service. This is off by default, needs `--allow-hosted`, and is refused for any engagement classified OFFICIAL: Sensitive or above. Keys stay in your OS keychain, or in an environment variable you name when you run `aa`. The [provider setup guide](docs/providers.md) covers local servers and each hosted provider: API keys, where they are kept and the NC-only rule. See also [Amendment A1](docs/BUILD-SPEC.md#amendment-a1-15-december-2026-code-style-and-hosted-model-providers) and [decision 0002](docs/decisions/0002-hosted-model-providers.md). Consumer subscriptions such as ChatGPT Plus or Google Antigravity can't be used, because they offer no API for other apps; an API key from the same provider works instead.

## Development

Requires [Bun](https://bun.sh) 1.4.4 or later (pinned in `.bun-version`).

```sh
bun install --frozen-lockfile
bun run verify        # typecheck, lint and tests (repo checks join in P0-T3)
bun run aa --version  # run the CLI from source
bun run build:host    # compile a single binary for this machine into dist/host/aa
```

Repository layout:

```
apps/cli/            the aa command: commander wiring, config, logger
apps/desktop/        the optional desktop app: React webview and a thin Tauri shell around aa
packages/core/       zod schemas, ids, errors, Result type, ports
packages/crypto/     key hierarchy, AEAD, file encryption, token blinding (the only crypto)
packages/store/      encrypted SQLite store (the only SQL)
packages/audit/      hash-chained, signed audit log
packages/controls/   ISM OSCAL catalogue, baselines, applicability
packages/parse/      file parsers, run only inside the sandbox
packages/sandbox/    isolated parse process: framing, timeouts, memory watchdog
packages/ingest/     folder walk, hashing, encryption, chunking
packages/vector/     encrypted vector shards
packages/search/     blinded keyword search, hybrid search
packages/memory/     engagement memory
packages/rules/      deterministic checks (FR-40 to FR-50)
packages/llm/        model client and endpoint allow-list (the only network)
packages/guards/     citation and vocabulary guards, injection screening
packages/agent/      read-only tools and the propose-verify-record loop
packages/export/     controls matrix, report drafts, sealed package
packages/ui/         Ink review screen and the interactive app's shell
packages/eval/       synthetic evidence pack and evaluation suite
tools/               repo checks and release tooling (from P0-T3)
docs/                build spec, PRD, implementation plan, decision records
```

## Documents

- [Build specification](docs/BUILD-SPEC.md): the single source of truth for how this repo is built.
- [Product requirements](docs/PRD.md): what the product must do (FR- and SR- ids).
- [Implementation plan](docs/IMPLEMENTATION-PLAN.md): why TypeScript on Bun, and the milestones.
- [The interactive app](docs/tui.md): `aa tui`, its commands and keys.
- [The desktop app](docs/desktop.md): an assessment step by step, then its screens, shortcuts, where its data lives and what it never stores.
- [Model providers](docs/providers.md): pointing `aa` at a local model server, or at a hosted provider by API key (NC engagements only).
- [Model server setup](docs/model-setup.md): installing a local model server offline.
- [Security notes for assessors](docs/security-notes.md), the [threat model](docs/threat-model.md) and a [template AI usage policy and AI impact note](docs/ai-usage-policy-template.md).
- [Getting help during the pilot](docs/pilot-support.md) and the [pilot checklist](docs/pilot-checklist.md).
- [Decision records](docs/decisions/).

## Contributing

Work is planned as task cards (one issue = one pull request into `staging`). See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Security issues: see [SECURITY.md](SECURITY.md).

## Note on names

"Assessor Agent" is a working name. IRAP is a program of the Australian Signals Directorate; this project is not affiliated with or endorsed by ASD.
