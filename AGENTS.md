# Rules for coding agents in this repo
Read docs/BUILD-SPEC.md (this document) before any change. One task card = one PR.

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

## Additions from the product owner (15 December 2026)

These extend the rules above and are recorded in docs/BUILD-SPEC.md, Amendment A1. Where they differ from a rule above, these win.

- DRY, strictly: one definition per concept. Before writing a helper, search the repo for an existing one and reuse or move it to the right package.
- No source file over 500 lines (tests and fixtures included): `.ts`, `.tsx`, `.js`, `.json` and `.md` files under `packages/`, `apps/` and `tools/`. Split by responsibility before you reach the limit. The repo checks from P0-T3 will fail `bun run check` on a longer file. `docs/`, `bun.lock` and ASD's vendored ISM OSCAL release in `packages/assets/src/ism/` (third-party data kept byte for byte, #84; also left out of Biome) are exempt.
- Clean code: small single-purpose modules, descriptive names, no dead code, no commented-out code.
- Imports: other packages as `@aa/<name>`; files inside your own package as `#src/<path>`. Never climb out of a package with `../`; the P0-T3 dependency check will fail on it.
- Hosted model providers (Amendment A1) are the one exception to "no hosted service": code for them lives only in `packages/llm`, is off unless `--allow-hosted` is given, is refused with exit code 2 for OS, P, S and TS engagements (checked at setup and before every model call), and reads API keys only from the OS keychain through `packages/crypto` or from an environment variable named at run time. No other hosted service or telemetry is allowed, except connectors as below. The one update check is `aa update` and its counterparts in the apps (Amendment A7): only when the user asks or has opted in, only to the project's GitHub releases, only from `packages/llm`, and nothing is installed unless its signature verifies.
- Connectors (Amendment A8) read evidence from GitHub, Vercel, AWS, Google Cloud and Azure when an assessor asks: code for them lives only in `packages/llm`, sends only the calls in that connector's fixed table (host, method, path and, where the provider names it in a header or parameter, the operation), and never one that changes the client's system. No model tool, schedule or screen load may start one. A pasted key is kept only in the OS keychain through `packages/crypto`; one from a named environment variable is never stored. Collected bytes stay in memory until ingest seals them, with secrets masked first, or the document left out where masking is not possible. Collected content is parsed only in the sandbox child, with one exception (product owner, 30 December 2026): `packages/llm` may read a provider's own API reply in the main process, only to take out the fields named in the code. Tests use recorded synthetic replies only, never a live account.
