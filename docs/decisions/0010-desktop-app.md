# 0010: A desktop app (Tauri) over the `aa` binary as a sidecar

- **Status:** accepted (product owner, 21 December 2026)
- **Decided by:** Nabeel (product owner)
- **Tracking:** epic #229, issues #230 to #246 (milestone v0.3.0)

## Context

Assessors asked to do everything Assessor Agent does without a terminal: first-run setup, engagements, models and API keys, evidence, questions, mapping, gaps, review, RFIs, memory, exports, sealing and audit checks. The CLI and the terminal app (`aa tui`, decision 0004) stay as they are; scripts keep using `aa`. The desktop app is one more front end over the same code.

## Options weighed for how the GUI reaches the Bun core

1. **Rewrite the core in Rust.** Two implementations of every check, audit record and refusal; against P7 (one source of truth) and a large, risky port of the crypto and store. Rejected.
2. **A local HTTP server in `aa`, with the webview as its client.** Opens a port that any local process can reach while an engagement is unlocked, and needs an authentication scheme of its own. Rejected: no port is opened.
3. **Compile the core into the webview.** Keys and client data would live in the renderer, the least trusted part of the app, and the webview would need file system access. Rejected.
4. **Run the existing `aa` binary as a sidecar and talk to it over stdio.** Chosen.

## Decision

### Engine: the `aa` binary as a sidecar

- The Tauri shell starts the `aa` binary that the installer already placed, with the hidden `aa __gui` command (named like `aa __parse`), and keeps it for the session.
- They speak newline-delimited JSON over the child's stdin and stdout (P14-T2). The schemas are defined once in `packages/core` (`GuiRequest`, `GuiEvent`, `GuiActionSpec`); the sidecar refuses any other line with exit code 1 semantics.
- The sidecar drives the same pieces as the terminal app: the action registry in `apps/cli/src/tui/actions`, the `Prompter` port, `Work` stages and the shared session (`apps/cli/src/tui/session.ts`: the engagement held open, the idle lock, a lock that waits for work to end). Since #302 it runs jobs side by side where they do not conflict (`packages/core/src/gui-jobs.ts`): one long job in the background, with reading, asking, reviewing and noting beside it; settings, exports and seals run alone. Each job has its own output, prompts and secrets, and its events carry its request's id. Every action therefore runs the same code as its `aa` command, with the same checks, audit records and refusals. A result goes to the app as the same object `--json` prints.
- **There is no product logic in Rust or in the webview.** Rust starts, watches and stops the sidecar, passes lines through, keeps the window and opens native dialogs. The webview only draws.
- The sidecar holds the engagement keys. A passphrase, recovery code or API key goes once from the webview, through Rust, to the sidecar in the request that needs it, and is never echoed in an event or a log. The one secret that goes the other way is a new engagement's recovery code, shown once.
- If its stdin closes, the sidecar locks the engagement (recorded as `engagement.locked`) and exits. If the sidecar dies, the shell restarts it once; after a second crash it shows "The engine stopped. Your engagement was locked." with a Restart button. Engagement work is never retried silently.
- The app and the sidecar must be the same version; the shell runs `aa --version` before it starts the sidecar, refuses a mismatched one and says which versions it found. A test fails if the versions in `apps/desktop/package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock` drift from the CLI's.
- The shell finds the engine where the installer placed it: beside the app's own executable, in the macOS bundle's `Resources`, or in the install folders of decision 0009. Only a debug build takes `AA_DESKTOP_SIDECAR`, so nothing in the environment can swap the engine of a release build.

### Frontend stack: React

- React 19 with react-dom in the webview, bundled to static assets with Bun's own bundler (`bun run build:desktop-ui`, an HTML entry point, into `dist/desktop-ui`), so no bundler is added. The webview is type-checked with DOM types through `tsconfig.desktop.json` at the repo root, because `check:deps` allows no TypeScript config under `apps/`.
- The pure state modules of the terminal app are reused as they are, through a new `@aa/ui/pure` entry that loads no Ink: `packages/ui/src/shell` (`fuzzy.ts`, `form.ts`, `select.ts`) for the palette, forms and lists, and `packages/ui/src/review` (state, filters, keys, highlights, details form, windowing) for the review screen. The keyboard map has one definition (`KEYMAP`) for both apps.

### New dependencies (approved 21 December 2026)

| Dependency | Pinned version | Licence | Where |
|---|---|---|---|
| Rust toolchain | 1.97.0 (`rust-toolchain.toml`) | MIT OR Apache-2.0 | CI and builds only |
| `tauri` crate | 2.13.1 | Apache-2.0 OR MIT | `apps/desktop/src-tauri` |
| `tauri-build` crate | 2.8.1 | Apache-2.0 OR MIT | build script |
| `tauri-plugin-dialog` crate | 2.9.0 | Apache-2.0 OR MIT | native file and folder dialogs |
| `tauri-plugin-opener` crate | 2.7.3 | Apache-2.0 OR MIT | reveal a path in the file manager |
| `tauri-plugin-single-instance` crate | 2.5.5 | Apache-2.0 OR MIT | a second launch focuses the first |
| `serde`, `serde_json` crates | 1.0.230, 1.0.157 | MIT OR Apache-2.0 | already pulled in by Tauri; used for line framing |
| `@tauri-apps/api` | 2.13.0 | Apache-2.0 OR MIT | webview: invoke and events |
| `react-dom` | 19.3.1 | MIT | webview |
| `@types/react-dom` | 19.3.0 | MIT | types for react-dom (see "Asked for approval") |
| `tauri-driver` crate | 2.2.0 | Apache-2.0 OR MIT | end-to-end tests, installed in CI only |

React 19.3.1 was already approved for the terminal app. Every JavaScript package is on the approved list that `tools/checks/src/approved.ts` and `bun run check:approved-deps` enforce. Cargo versions are pinned exactly (`=x.y.z`) and `Cargo.lock` is committed. No shell plugin is used: the shell starts the sidecar with Rust's standard library, so there is nothing for the webview to spawn. The JavaScript wrappers of the dialog and opener plugins are not added either; the webview calls their commands through `@tauri-apps/api`.

**Approved by the product owner on 21 December 2026:** `tauri-plugin-single-instance` and `@types/react-dom`, as parts of "Tauri 2 crates and plugins" and "React (with react-dom)"; `axe-core` 4.14.1 (MPL-2.0, test-only) for the automated accessibility checks, with a licence exception for that one package; the recovery code is shown once with Copy only and never written to a file by the app; and the end-to-end WebDriver client may reach `tauri-driver` on 127.0.0.1 only, from that one test file, as a narrow, tested exception in the network check.

### Security model

- **Only bundled assets load.** The Content Security Policy is `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. No remote origin, no CDN, no web font.
- **Capabilities allow exactly three things:** start and talk to the bundled sidecar (the app's own `sidecar_start`, `sidecar_send` and `sidecar_stop` commands), open file and folder dialogs (`dialog:allow-open`, `dialog:allow-save`), and reveal a path in the file manager (`opener:allow-reveal-item-in-dir`). Tauri's event listening (`core:event:allow-listen`, `allow-unlisten`) carries the sidecar's lines to the webview. A test fails if the capability file grants anything else.
- **No updater plugin and no telemetry** (P1). Updates come through the sidecar, only when asked for ([decision 0014](0014-in-app-updates.md)); the shell and the webview still make no request. Devtools are off in release builds.
- **Navigation is pinned.** External navigation, new windows and deep links are refused; links to the bundled guide open inside the app.
- **No port is opened.** The channel is the child's stdio.
- **Webview storage holds no client data.** The webview keeps engagement data in memory only; nothing of an engagement goes to `localStorage`, `sessionStorage`, IndexedDB, the Cache API or cookies. One `localStorage` key holds the app's own settings, each checked by a schema: theme, text size, the data folder path, the idle minutes and whether setup was done. The shell keeps the window's size and position in `window.json` in the app's config folder. The assessor's name is kept for the session only, as the terminal app keeps it. On Windows the WebView2 user data folder is placed in the app's local data folder and holds no engagement data; WebView2 crash dumps are turned off with `--disable-breakpad`. On macOS and Linux, WebKit's caches hold only the bundled assets. An end-to-end test searches the app data folder after a run for client strings and API keys (P14-T17).
- **Hosted providers** follow Amendment A1: NC engagements only, behind a consent equal to `--allow-hosted` (audited), refused with exit code 2 for OS, P, S and TS in the UI and again by the sidecar, which runs the CLI's own gate.

### What stays CLI-only

The hidden `aa __parse` worker (started by the sidecar as today) and scripted `--json` use. `aa tui` is not ported: the app replaces it, with a launch argument to open an engagement. Everything an assessor does is reachable from the app; a test fails if a terminal app action has no GUI entry point.

### Shipping: one installer per platform

The Phase 13 installers gain an optional "Desktop app" component, off by default and asked during install; silent installs choose it with a flag (P14-T16). On `.deb` and `.rpm` it is a separate `assessor-agent-desktop` package. The app uses the `aa` binary the installer placed as its sidecar, so there is one copy of the engine. The CLI stays one executable on its own.

### P6 amendment

P6 is relaxed for the desktop app only: it may depend on WebKitGTK (Linux) and the WebView2 runtime (Windows). The CLI keeps P6 as written. Recorded as Amendment A4 in `docs/BUILD-SPEC.md`.

### Evidence library

A read-only `evidence.list` request (and `evidence.detail` for one file's chunks and its possible prompt injection flags, FR-15) lists the stored evidence for the Evidence library screen: display name, media type, size, label, supplier, ingest date and chunk count, decrypted only in the sidecar. A read-only `evidence.check` request (#257) says whether each path queued for ingest is a folder, a ZIP archive, a file, missing or unreadable, with the same check `aa ingest` makes; it reads no file's contents and needs no engagement open, and the webview never reads files itself.

### Signing

The desktop app is signed with the same certificates as #225 section 7, from the `release` environment, when they exist. Until then the desktop builds are unsigned and the release notes say so, as for the installers today.

## Spike

The shape was proved end to end before any screen was built, against the synthetic NC engagement on Linux: the window opens, the sidecar starts and reports its version, the engagement unlocks, an ingest runs with live stages, Stop ends it after the file in hand, and the engagement locks. The same path is the sidecar's integration test (`apps/cli/test/gui-flow.test.ts`) and the start of the end-to-end suite.

## Consequences

- One more release artefact per platform inside the existing installers, and a Rust toolchain in CI for the desktop jobs only.
- A new terminal app action needs a GUI entry point; the coverage test enforces it.
- The CLI's audit records, refusals and results are the app's by construction; tests compare the sidecar's results with `--json`.
- Automated accessibility checks run `axe-core` inside the real webview through tauri-driver, beside the repo's own checks (labels, roles, contrast of the theme tokens, keyboard order).
