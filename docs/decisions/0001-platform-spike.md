# 0001: Platform spike (P0-T5)

- **Status:** results recorded; every decision closed (#75, #76, #77). The checks that still need a person at a real machine are tracked in #225 (see "Follow-up, 19 December 2026").
- **Task:** P0-T5, issue #13, PR #74
- **Evidence:** CI run [49610014006](https://github.com/nabeel-w/assessor-agent/actions/runs/49610014006) (commit f12b1fe), workflow `.github/workflows/spike.yml`, JSON results in the run's `spike-results-*` artefacts and in each `run (...)` job log. Earlier runs on the same PR: [49607967816](https://github.com/nabeel-w/assessor-agent/actions/runs/49607967816) (found the Windows SQLite close issue) and [49609262106](https://github.com/nabeel-w/assessor-agent/actions/runs/49609262106) (repeated the darwin-x64 keychain failure).
- **Bun:** 1.4.4 (38afee6c8) on every runner.

## Question

BUILD-SPEC, Package decisions marks several items "verify": they were tested only in a Linux sandbox. Phase 1 must not start until each is marked pass, fail or workaround on all six targets (Appendix F).

## Method

`tools/spike` (dev tooling, see its README) runs one small check per item and prints one JSON result per item. The workflow cross-compiles it on `ubuntu-24.04` for the six targets (as the product build does), then on each native runner of the platform matrix runs:

- **compiled**: the downloaded binary, first, before checkout or install, so nothing can come from a `node_modules` folder;
- **bun**: the same code from source;
- extra passes: Linux with GNOME Keyring on a D-Bus session (`+gnome-keyring`), macOS with Homebrew SQLite through `Database.setCustomSQLite` (`+brew-sqlite`), and macOS with an ad-hoc re-signed copy of the binary (`+adhoc-signed`).

All data is synthetic. `Bun.secrets` is tested with random values that are written, compared in memory and deleted; no value is printed.

## Verdict per verify item

| Verify item (Package decisions / Platform matrix) | Verdict | Summary | Decision |
|---|---|---|---|
| `Bun.secrets` on macOS | **workaround** (arm64 pass) | Round trip passes on macos-15 (source and binary) and from source on macos-15-intel. The cross-compiled darwin-x64 binary fails with errSecAuthFailed (-25293): it keeps Bun's original Developer ID signature (Identifier `bun`, TeamIdentifier 7FRXF46ZSN, hardened runtime), which no longer matches. An ad-hoc re-signed copy passes. darwin-arm64 binaries are already ad-hoc linker-signed. | Re-sign darwin-x64 after cross-compiling (release signing does this; CI and dev builds must too): #77 |
| `Bun.secrets` on Windows | **pass** | Round trip with `persist: "local"`, values of 44 and 512 characters, on windows-latest and windows-11-arm, source and binary. | none |
| `Bun.secrets` on Linux | **workaround** (headless) / **pass** (desktop) | Headless runners throw `ERR_SECRETS_PLATFORM_ERROR: libsecret not available` (the library is not installed), as the spec expects; the passphrase-only unlock is the fallback. With `libsecret-1-0` and an unlocked GNOME Keyring the round trip passes on x64 and arm64, source and binary. | Spec fallback stands; `aa doctor` should report which path is in use |
| FTS5 and `contentless_delete` in macOS SQLite | **pass** | macOS 15 system SQLite is 3.43.2 (contentless_delete arrived in 3.43.0) with FTS5; insert, delete and MATCH work on both macOS runners. Other targets use Bun's bundled 3.53.4. WAL, `secure_delete`, `temp_store=MEMORY`, foreign keys and STRICT tables work everywhere. `setCustomSQLite` with Homebrew SQLite (3.53.4 on Intel, 3.54.1 on Apple silicon) also works, but is not needed and would mean shipping a native library. | Use the system SQLite on macOS; no custom SQLite |
| Ink on Windows terminals | **workaround** | Ink 8 renders a bordered panel with `renderToString` and with `render()` to a non-TTY stream on all six runners from source. Compiled binaries need two build changes: `format: "esm"` (Ink and yoga-layout use top-level await, which the default CommonJS bytecode output rejects) and a stub for `react-devtools-core`. See "Not verified" for what needs a person at a real terminal. | #77 |
| Argon2id on arm64 | **pass** | `node:crypto` `argon2Sync` matches the RFC 9106 Argon2id test vector on all six targets; at the spec's cost (m = 64 MiB, t = 3, p = 1) it takes 120 to 360 ms (table below). The fallback (hash-wasm) is not needed. | none |
| `.eml` library compiled (postal-mime) | **pass** | Encoded-word UTF-8 subject, ISO-8859-1 quoted-printable body and a base64 attachment parse correctly from source and in the binary on all six. | none |
| `.msg` library compiled (@kenjiuno/msgreader) | **workaround** | Parses a synthetic `.msg` (built in memory with the library's own CFB writer) on all six. In a bundled binary the default import resolves to `module.exports` instead of the class, so `packages/parse` needs a two-line interop (`msgReaderClass` in the spike). | Code change in P2; listed in #77 |
| tesseract.js offline start | **workaround** (start) / **fail** (bundled `eng` data) | The worker and WASM core start with no language and a local, empty language folder on all six, from source and as a binary, so no download path is reached. The binary needs the worker script as a second entrypoint (`workerPath`) and the `.wasm.js` core builds (WASM inlined; +60 MB with all four variants). There is no approved source for `eng.traineddata`, so OCR itself was not run. | #75 |
| `@commander-js/extra-typings` matches commander | **pass** | Both pinned and resolved at 15.1.0 (unit test `tools/spike/test/versions.test.ts`). | none |
| Bun at least 1.4.4 | **pass** | 1.4.4 on every runner. | none |
| bge-small-en-v1.5 licence | **fail (not verified)** | Not a platform check; the spike makes no network calls. | #76 |
| Ollama on Windows arm64 | **fail (not verified)** | Ollama is documented, not bundled; not downloaded or run in CI. | #76 |

## Results by platform

Item × platform, every mode that ran. Generated with `bun tools/spike/src/report.ts` from the final run's results.

| Item | linux-x64 | linux-arm64 | darwin-x64 | darwin-arm64 | win32-x64 | win32-arm64 |
|---|---|---|---|---|---|---|
| bun-runtime | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass |
| bun-secrets | compiled: workaround<br>bun: workaround<br>bun+gnome-keyring: pass<br>compiled+gnome-keyring: pass | compiled: workaround<br>bun: workaround<br>bun+gnome-keyring: pass<br>compiled+gnome-keyring: pass | compiled: fail<br>bun: pass<br>compiled+adhoc-signed: pass | compiled: pass<br>bun: pass<br>compiled+adhoc-signed: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass |
| sqlite-fts5 | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass<br>bun+brew-sqlite: pass<br>compiled+brew-sqlite: pass | compiled: pass<br>bun: pass<br>bun+brew-sqlite: pass<br>compiled+brew-sqlite: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass |
| argon2id-node-crypto | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass |
| argon2id-bun-password | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass |
| ink-render | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass |
| eml-postal-mime | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass | compiled: pass<br>bun: pass |
| msg-msgreader | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass |
| tesseract-offline-start | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass | compiled: workaround<br>bun: pass |

### Argon2id timing (m = 64 MiB, t = 3, p = 1; median of 3, milliseconds)

| Platform | `node:crypto` argon2Sync (bun / compiled) | `Bun.password` argon2id (bun / compiled) |
|---|---|---|
| linux-x64 | 132 / 131 | 130 / 132 |
| linux-arm64 | 147 / 146 | 147 / 145 |
| darwin-x64 | 298 / 362 | 297 / 360 |
| darwin-arm64 | 164 / 219 | 153 / 205 |
| win32-x64 | 172 / 175 | 178 / 172 |
| win32-arm64 | 143 / 131 | 133 / 129 |

Shared CI runners are noisy: darwin-x64 ranged from 252 to 521 ms in the recorded run, and the later run on the head commit showed an 838 ms median with one run at 1,074 ms. Treat these as order of magnitude. Every target unlocks in about a second or less; slow Intel Macs are the worst case. `Bun.password` returns a PHC string, not a raw key, so it cannot replace `argon2Sync` for deriving the passphrase key; it was timed only for comparison.

## Other findings

- **Windows: SQLite files stay locked until every statement is finalized.** The first run failed on both Windows runners with EBUSY when deleting the temporary folder after `db.close()`: one prepared statement was not finalized, so Bun closed the database lazily. Finalizing it and closing with `db.close(true)` fixed it. `packages/store` must finalize its statements and close strictly, or `aa destroy` and test clean-up will fail on Windows.
- **Linux headless means no libsecret at all**, not only no daemon: the error comes before any D-Bus call. `aa doctor` can tell the two cases apart from the error code only if `packages/crypto` keeps it.
- **Compiled darwin-x64 smoke tests in P0-T4 do not touch the keychain**, so they did not show the signature problem; any later keychain test on `macos-15-intel` needs the re-sign step.

## Decisions

| Finding | Decision | Owner |
|---|---|---|
| darwin-x64 keychain failure | Workaround: re-sign darwin-x64 binaries after cross-compiling. Approved on #77 (2026-12-16); CI's macOS smoke test re-signs and runs a keychain round trip, and `tools/build` re-signs dev builds on a Mac | human (two reviewers, build scripts) |
| Ink and tesseract.js in compiled binaries | Workaround: ESM bytecode, `react-devtools-core` stub, tesseract worker entrypoint and inlined WASM. Approved on #77 (2026-12-16); all four are in `tools/build` (BUILD-SPEC, Build rules). Since PR #105's review (B1) the stub is Ink's own DevTools module, compiled in as an empty module, so neither React DevTools nor Ink's hook that dials `localhost:8097` is in the binary | human |
| msgreader default import | Workaround in `packages/parse` code (P2) | P2 task |
| Headless Linux keychain | Spec fallback (passphrase-only unlock) stands | none |
| `eng` OCR data has no approved source | `@tesseract.js-data/eng`, pinned and embedded through `packages/assets` (owner decision on #75, 2026-12-16; P2-T5) | human |
| bge-small licence, Ollama Windows arm64 | MIT, from the model card; Ollama checked on `windows-11-arm` by `.github/workflows/ollama-arm64.yml` (#76; "Follow-up, 19 December 2026") | human |
| macOS SQLite | System SQLite is enough; no custom SQLite | none |
| Argon2id | Keep `node:crypto` `argon2Sync`; hash-wasm fallback not needed | none |
| `Bun.secrets` | Keep; @napi-rs/keyring fallback not needed | none |

## Not verified (needs a person or other hardware)

- **Ink in real Windows terminals**: CI has no console, so stdout is a pipe. Rendering, colours, box-drawing glyphs, resize, raw-mode keyboard input (`useInput`) and `NO_COLOR` need a person in Windows Terminal, PowerShell 7, Windows PowerShell 5.1 and `cmd.exe` (conhost) on x64 and arm64, with the review screen once it exists.
- **Keychain prompts on real machines**: CI keychains are unlocked and have no user. Still to try by hand: macOS with a signed and notarized binary (prompt text, "Always allow", behaviour after an update changes the signature), Windows with a roaming profile, Linux desktops with KDE Wallet instead of GNOME Keyring.
- **musl builds**: the spike ran only the six first-class targets.
- **Actual OCR** and the two items in #76.

## Follow-up, 19 December 2026 (#76, #80)

What CI or the published sources now settle, and what still needs a person.

| Item | Result | How |
|---|---|---|
| bge-small-en-v1.5 licence | **pass**: MIT | The model card's licence field is `mit`, and its README says "FlagEmbedding is licensed under the MIT License. The released models can be used for commercial purposes free of charge." The upstream repository (`FlagOpen/FlagEmbedding`) is MIT. The model's Hugging Face repository has no LICENSE file of its own, so a firm that documents the model should cite the model card. The model is documented, not bundled, so the licence gate (`check:licence`, packages only) does not list it. |
| Ollama on Windows arm64 | **pass** | `.github/workflows/ollama-arm64.yml` on `windows-11-arm`, run [50502714419](https://github.com/uprez-net/assessor-agent/actions/runs/50502714419): Ollama v0.40.24's `ollama-windows-arm64.zip` (SHA-256 checked) is a native ARM64 executable (PE machine `0xAA64`) and serves on 127.0.0.1. `/v1/chat/completions` answered plainly and with `json_schema` structured output (`qwen2.5:0.5b`, digest `a8b0c515…`), and `/v1/embeddings` returned 1,024 dimensions (`qwen3-embedding:0.6b`, digest `ac6da0df…`). `aa model test` passed for chat (190 ms) and embeddings (80 ms) through `aa`'s own client. The tier's 20B+ chat model does not fit a CI runner, so a small stand-in was used; the server, API and client path are the same. One finding: on Windows, the `ollama` CLI looks for the desktop app when its check of the server fails, so headless setups should use the REST API or the installer's background app. |
| musl: SQLite on Alpine | **pass** | CI's `smoke-musl` job (x64 and arm64, `alpine:3`, networking blocked) requires `aa doctor --offline` to report the `sqlite` check as ok, and creates, unlocks, reads and verifies an engagement. |
| musl: keychain fallback on Alpine | **pass** | The same job requires the `keychain` check to be skipped (no Secret Service), not failed, then runs an engagement end to end with the passphrase only: `aa init` reports `"keychain": false`, `aa unlock` reports `"via": "passphrase"`, `aa audit verify` with the key init printed reports `intact`, and `aa destroy` removes it. |
| tesseract.js start with networking blocked | **pass** | Covered since P2-T5: CI runs `aa doctor --offline` from the binary under `unshare --net` on Linux and in `alpine:3` with `--network none`, and requires the `ocr` check, which reads a self-test image with the embedded language data, to be ok. |
| Ink in real Windows terminals and macOS Terminal | still needs a person | #225 (with #162's review-screen check) |
| Keychain prompts on real machines | still needs a person | #225: signed and notarised macOS build, Windows roaming profile, KDE Wallet |

## Appendix: every result

| Item | Platform | Mode | Status | ms | Detail |
|---|---|---|---|---|---|
| argon2id-bun-password | linux-x64 | bun | pass | 663 | Bun.password m=64MiB t=3 (p fixed at 1): median 130 ms (runs: 130, 130, 135) |
| argon2id-bun-password | linux-x64 | compiled | pass | 647 | Bun.password m=64MiB t=3 (p fixed at 1): median 132 ms (runs: 132, 132, 129) |
| argon2id-bun-password | linux-arm64 | bun | pass | 730 | Bun.password m=64MiB t=3 (p fixed at 1): median 147 ms (runs: 147, 144, 147) |
| argon2id-bun-password | linux-arm64 | compiled | pass | 724 | Bun.password m=64MiB t=3 (p fixed at 1): median 145 ms (runs: 145, 145, 145) |
| argon2id-bun-password | darwin-x64 | bun | pass | 1677 | Bun.password m=64MiB t=3 (p fixed at 1): median 297 ms (runs: 297, 256, 301) |
| argon2id-bun-password | darwin-x64 | compiled | pass | 1643 | Bun.password m=64MiB t=3 (p fixed at 1): median 360 ms (runs: 314, 367, 360) |
| argon2id-bun-password | darwin-arm64 | bun | pass | 767 | Bun.password m=64MiB t=3 (p fixed at 1): median 153 ms (runs: 149, 153, 156) |
| argon2id-bun-password | darwin-arm64 | compiled | pass | 967 | Bun.password m=64MiB t=3 (p fixed at 1): median 205 ms (runs: 235, 205, 168) |
| argon2id-bun-password | win32-x64 | bun | pass | 885 | Bun.password m=64MiB t=3 (p fixed at 1): median 178 ms (runs: 179, 178, 171) |
| argon2id-bun-password | win32-x64 | compiled | pass | 864 | Bun.password m=64MiB t=3 (p fixed at 1): median 172 ms (runs: 172, 172, 176) |
| argon2id-bun-password | win32-arm64 | bun | pass | 669 | Bun.password m=64MiB t=3 (p fixed at 1): median 133 ms (runs: 130, 133, 139) |
| argon2id-bun-password | win32-arm64 | compiled | pass | 649 | Bun.password m=64MiB t=3 (p fixed at 1): median 129 ms (runs: 130, 129, 125) |
| argon2id-node-crypto | linux-x64 | bun | pass | 412 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 132 ms (runs: 149, 131, 132) |
| argon2id-node-crypto | linux-x64 | compiled | pass | 407 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 131 ms (runs: 147, 129, 131) |
| argon2id-node-crypto | linux-arm64 | bun | pass | 453 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 147 ms (runs: 160, 145, 147) |
| argon2id-node-crypto | linux-arm64 | compiled | pass | 455 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 146 ms (runs: 162, 146, 146) |
| argon2id-node-crypto | darwin-x64 | bun | pass | 896 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 298 ms (runs: 344, 298, 252) |
| argon2id-node-crypto | darwin-x64 | compiled | pass | 1181 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 362 ms (runs: 362, 297, 521) |
| argon2id-node-crypto | darwin-arm64 | bun | pass | 482 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 164 ms (runs: 171, 164, 145) |
| argon2id-node-crypto | darwin-arm64 | compiled | pass | 640 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 219 ms (runs: 219, 192, 228) |
| argon2id-node-crypto | win32-x64 | bun | pass | 526 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 172 ms (runs: 182, 170, 172) |
| argon2id-node-crypto | win32-x64 | compiled | pass | 528 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 175 ms (runs: 181, 171, 175) |
| argon2id-node-crypto | win32-arm64 | bun | pass | 427 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 143 ms (runs: 146, 138, 143) |
| argon2id-node-crypto | win32-arm64 | compiled | pass | 392 | RFC 9106 vector matches; m=64MiB t=3 p=1: median 131 ms (runs: 133, 128, 131) |
| bun-runtime | linux-x64 | bun | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | linux-x64 | compiled | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | linux-arm64 | bun | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | linux-arm64 | compiled | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | darwin-x64 | bun | pass | 1 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | darwin-x64 | compiled | pass | 1 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | darwin-arm64 | bun | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | darwin-arm64 | compiled | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | win32-x64 | bun | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | win32-x64 | compiled | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | win32-arm64 | bun | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-runtime | win32-arm64 | compiled | pass | 0 | Bun 1.4.4 (38afee6c8) |
| bun-secrets | linux-x64 | bun | workaround | 3 | no Secret Service: ERR_SECRETS_PLATFORM_ERROR: libsecret not available; fallback per spec is passphrase-only unlock (AA_PASSPHRASE_FILE) |
| bun-secrets | linux-x64 | bun+gnome-keyring | pass | 16 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | linux-x64 | compiled | workaround | 1 | no Secret Service: ERR_SECRETS_PLATFORM_ERROR: libsecret not available; fallback per spec is passphrase-only unlock (AA_PASSPHRASE_FILE) |
| bun-secrets | linux-x64 | compiled+gnome-keyring | pass | 13 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | linux-arm64 | bun | workaround | 5 | no Secret Service: ERR_SECRETS_PLATFORM_ERROR: libsecret not available; fallback per spec is passphrase-only unlock (AA_PASSPHRASE_FILE) |
| bun-secrets | linux-arm64 | bun+gnome-keyring | pass | 23 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | linux-arm64 | compiled | workaround | 1 | no Secret Service: ERR_SECRETS_PLATFORM_ERROR: libsecret not available; fallback per spec is passphrase-only unlock (AA_PASSPHRASE_FILE) |
| bun-secrets | linux-arm64 | compiled+gnome-keyring | pass | 21 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | darwin-x64 | bun | pass | 253 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | darwin-x64 | compiled | fail | 709 | ERR_SECRETS_AUTH_FAILED: The user name or passphrase you entered is not correct. (code: -25293) |
| bun-secrets | darwin-x64 | compiled+adhoc-signed | pass | 178 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | darwin-arm64 | bun | pass | 348 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | darwin-arm64 | compiled | pass | 94 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | darwin-arm64 | compiled+adhoc-signed | pass | 94 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | win32-x64 | bun | pass | 42 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | win32-x64 | compiled | pass | 28 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | win32-arm64 | bun | pass | 74 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| bun-secrets | win32-arm64 | compiled | pass | 35 | set/get/overwrite/delete round trip, value lengths 44 and 512 |
| eml-postal-mime | linux-x64 | bun | pass | 4 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | linux-x64 | compiled | pass | 2 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | linux-arm64 | bun | pass | 7 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | linux-arm64 | compiled | pass | 2 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | darwin-x64 | bun | pass | 12 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | darwin-x64 | compiled | pass | 8 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | darwin-arm64 | bun | pass | 5 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | darwin-arm64 | compiled | pass | 4 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | win32-x64 | bun | pass | 7 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | win32-x64 | compiled | pass | 3 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | win32-arm64 | bun | pass | 7 | postal-mime parsed a synthetic multipart message |
| eml-postal-mime | win32-arm64 | compiled | pass | 3 | postal-mime parsed a synthetic multipart message |
| ink-render | linux-x64 | bun | pass | 30 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false |
| ink-render | linux-x64 | compiled | workaround | 18 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false; compiled build needs: format "esm" (top-level await) and a react-devtools-core stub |
| ink-render | linux-arm64 | bun | pass | 43 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false |
| ink-render | linux-arm64 | compiled | workaround | 29 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false; compiled build needs: format "esm" (top-level await) and a react-devtools-core stub |
| ink-render | darwin-x64 | bun | pass | 80 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false |
| ink-render | darwin-x64 | compiled | workaround | 73 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false; compiled build needs: format "esm" (top-level await) and a react-devtools-core stub |
| ink-render | darwin-arm64 | bun | pass | 86 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false |
| ink-render | darwin-arm64 | compiled | workaround | 26 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false; compiled build needs: format "esm" (top-level await) and a react-devtools-core stub |
| ink-render | win32-x64 | bun | pass | 40 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false, TERM set |
| ink-render | win32-x64 | compiled | workaround | 25 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false, TERM set; compiled build needs: format "esm" (top-level await) and a react-devtools-core stub |
| ink-render | win32-arm64 | bun | pass | 48 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false, TERM set |
| ink-render | win32-arm64 | compiled | workaround | 30 | Ink rendered a bordered panel (4 lines, 60 columns); stdout isTTY=false, TERM set; compiled build needs: format "esm" (top-level await) and a react-devtools-core stub |
| msg-msgreader | linux-x64 | bun | pass | 2 | msgreader parsed a synthetic CFB .msg; default import resolved to class |
| msg-msgreader | linux-x64 | compiled | workaround | 1 | msgreader parsed a synthetic CFB .msg; default import resolved to module.exports; needs msgReaderClass() interop |
| msg-msgreader | linux-arm64 | bun | pass | 3 | msgreader parsed a synthetic CFB .msg; default import resolved to class |
| msg-msgreader | linux-arm64 | compiled | workaround | 2 | msgreader parsed a synthetic CFB .msg; default import resolved to module.exports; needs msgReaderClass() interop |
| msg-msgreader | darwin-x64 | bun | pass | 7 | msgreader parsed a synthetic CFB .msg; default import resolved to class |
| msg-msgreader | darwin-x64 | compiled | workaround | 5 | msgreader parsed a synthetic CFB .msg; default import resolved to module.exports; needs msgReaderClass() interop |
| msg-msgreader | darwin-arm64 | bun | pass | 3 | msgreader parsed a synthetic CFB .msg; default import resolved to class |
| msg-msgreader | darwin-arm64 | compiled | workaround | 1 | msgreader parsed a synthetic CFB .msg; default import resolved to module.exports; needs msgReaderClass() interop |
| msg-msgreader | win32-x64 | bun | pass | 3 | msgreader parsed a synthetic CFB .msg; default import resolved to class |
| msg-msgreader | win32-x64 | compiled | workaround | 2 | msgreader parsed a synthetic CFB .msg; default import resolved to module.exports; needs msgReaderClass() interop |
| msg-msgreader | win32-arm64 | bun | pass | 3 | msgreader parsed a synthetic CFB .msg; default import resolved to class |
| msg-msgreader | win32-arm64 | compiled | workaround | 2 | msgreader parsed a synthetic CFB .msg; default import resolved to module.exports; needs msgReaderClass() interop |
| sqlite-fts5 | linux-x64 | bun | pass | 15 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | linux-x64 | compiled | pass | 6 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | linux-arm64 | bun | pass | 59 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | linux-arm64 | compiled | pass | 17 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-x64 | bun | pass | 60 | SQLite 3.43.2 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-x64 | bun+brew-sqlite | pass | 41 | SQLite 3.53.4 (custom library /usr/local/opt/sqlite/lib/libsqlite3.dylib); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-x64 | compiled | pass | 390 | SQLite 3.43.2 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-x64 | compiled+brew-sqlite | pass | 14 | SQLite 3.53.4 (custom library /usr/local/opt/sqlite/lib/libsqlite3.dylib); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-arm64 | bun | pass | 25 | SQLite 3.43.2 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-arm64 | bun+brew-sqlite | pass | 22 | SQLite 3.54.1 (custom library /opt/homebrew/opt/sqlite/lib/libsqlite3.dylib); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-arm64 | compiled | pass | 31 | SQLite 3.43.2 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | darwin-arm64 | compiled+brew-sqlite | pass | 7 | SQLite 3.54.1 (custom library /opt/homebrew/opt/sqlite/lib/libsqlite3.dylib); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | win32-x64 | bun | pass | 61 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | win32-x64 | compiled | pass | 64 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | win32-arm64 | bun | pass | 73 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| sqlite-fts5 | win32-arm64 | compiled | pass | 65 | SQLite 3.53.4 (default library); ENABLE_FTS5 in compile_options: true |
| tesseract-offline-start | linux-x64 | bun | pass | 54 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run |
| tesseract-offline-start | linux-x64 | compiled | workaround | 39 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run; compiled build needs: worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds |
| tesseract-offline-start | linux-arm64 | bun | pass | 66 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run |
| tesseract-offline-start | linux-arm64 | compiled | workaround | 44 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run; compiled build needs: worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds |
| tesseract-offline-start | darwin-x64 | bun | pass | 171 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run |
| tesseract-offline-start | darwin-x64 | compiled | workaround | 107 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run; compiled build needs: worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds |
| tesseract-offline-start | darwin-arm64 | bun | pass | 153 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run |
| tesseract-offline-start | darwin-arm64 | compiled | workaround | 64 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run; compiled build needs: worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds |
| tesseract-offline-start | win32-x64 | bun | pass | 96 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run |
| tesseract-offline-start | win32-x64 | compiled | workaround | 57 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run; compiled build needs: worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds |
| tesseract-offline-start | win32-arm64 | bun | pass | 98 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run |
| tesseract-offline-start | win32-arm64 | compiled | workaround | 46 | worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run; compiled build needs: worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds |
