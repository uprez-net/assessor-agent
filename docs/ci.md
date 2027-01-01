# When CI runs, and what it runs

CI checks each tree once, runs only the jobs a change needs, and runs those side by side. Each
workflow's first job, `scope`, runs the shared
[`.github/actions/scope`](../.github/actions/scope/action.yml) action, and the jobs after it read
its outputs. A skipped job reports as skipped, which GitHub counts as passing.

## Layout of a CI run

```
scope ─┬─ static checks ──────┬─ verify ───────────────┐
       ├─ test (1/3 … 3/3) ───┤                        │
       ├─ sandbox, desktop ───┤                        │
       ├─ desktop end to end ─┘                        │
       └─ compile (8 targets) ─┬─ build (all targets) ─┼─ passed
                               ├─ smoke (6 runners) ───┤
                               └─ smoke (2 musl) ──────┘
```

- **static checks**: typecheck, Biome and the repo checks (`bun run static`), the changelog
  check of a release pull request into `main`, and the timed tests (`bun run test:timed`).
- **test**: `bun run test:parallel` in three shards; each takes every third test file and runs its
  files on every core of its runner, with a 15 s default per-test timeout (5 s when run alone)
  because files share the cores. Nightly and manual runs add the slow checks and use one
  shard, so the full evaluation suite's report is a single `eval-report` artefact.
- **desktop** (Linux, macOS, Windows): the desktop shell's `cargo fmt`, `clippy` and tests, a
  release build of the app and `bun test apps/desktop`.
- **desktop end to end** (Linux): the debug app driven through `tauri-driver` and
  WebKitWebDriver under Xvfb, with the compiled `aa` as its engine and the synthetic model server on 127.0.0.1: first run, a
  new NC engagement, ingest of the synthetic pack, search, ask, controls, map, gaps, review with
  details, an RFI raised and closed, export, seal, seal verify, audit verify, lock and destroy, an
  axe-core accessibility scan of the main screens, and a search of the data folder and the
  webview's storage for client text in clear
  (`apps/desktop/test/e2e`, named `*.e2e.ts` so the ordinary test run leaves it out). macOS has no
  WebDriver for its webview, so the window there is checked by hand before a release.
- **verify** and **build (all targets)** only collect results: each passes when the jobs before it
  passed or were not needed. They, and the smoke jobs, keep the names `main`'s ruleset requires.
- **compile**: one runner per target, each cross-compiling on Linux, so smoke starts as soon as
  the slowest target is built. Builds do not wait for tests.

**Timed tests.** A test that asserts a time budget, such as the 300 ms search over 200,000
vectors (P3-T2), would measure a busy machine beside other test files. Its file is named
`*.timed.test.ts`: the parallel run leaves it out and `bun run test:timed` runs it on its own.

`bun run verify` runs the same checks on your machine: `bun run static`, then `bun run test`
(every other test file in parallel, then the timed tests alone).

## What a change needs

[`tools/checks/src/ci-scope.ts`](../tools/checks/src/ci-scope.ts) sorts each changed path, with
tests. The widest need of any path decides:

| The change touches | Runs |
|---|---|
| Only documentation: `docs/`, `changelog/`, `.github/ISSUE_TEMPLATE/`, root Markdown, the pull request template, `CODEOWNERS` | Nothing |
| Only files that cannot change the binary: a package's `test/` folder, `tools/checks`, `tools/release`, `tools/site`, `tools/spike`, workflows other than `ci.yml`, `biome.json` | Static checks and tests |
| Anything else, including any path the lists do not name | Everything |

Documents that code or tests read always run CI: `README.md`, `docs/providers.md`, `docs/desktop.md`,
`docs/cli.md`, `docs/glossary.md` and the guides the offline bundle ships (`docs/install.md`,
`docs/offline-install.md`, `docs/model-setup.md` and `docs/pilot-support.md`). When code starts
reading another document, add it to `DOCS_READ_BY_CODE` in the same pull request. Markdown inside
`packages/`, `apps/` and `tools/` is measured by the repo checks, so it always runs CI too.

The website has its own workflow, [`pages.yml`](../.github/workflows/pages.yml). A pull request that touches
documentation or `tools/site` builds the site without publishing it, so a broken link or a missing picture
fails there even when the rest of CI has nothing to do ([The website](website.md)).

## A tree is checked once

A run that checks a tree and passes leaves a small artefact, `ci-passed-<tree>`. A later push or
pull request whose tree (the files, byte for byte) has one runs nothing again. In practice:

- A pull request into `staging` runs what its changes need.
- Merging it pushes to `staging` with the same tree, unless `staging` moved in between, so the push
  run finds the marker and stops after `scope`. If `staging` moved, the merged tree is new and
  is checked.
- The release pull request from `staging` into `main` has the tree `staging` already passed, so it
  runs only its changelog check; the required smoke jobs start and skip every step, because a
  skipped matrix job would not report the names `main`'s ruleset requires.
- While a release pull request is open, a merge into `staging` with a new tree starts two runs on
  one commit, the push's and the pull request's, and both check it. Neither may defer to the
  other: a run that skips reports `verify` as passed, and on that commit `main`'s ruleset would
  read it as the release's own check.

Markers come only from runs of this repo's own branches, never a fork's. A re-run (attempt 2 or
later) and a manual run never skip. A newer push to a pull request or to `staging` cancels the
older run, whose changes the newer commit carries.

## A release is rehearsed once

The Release workflow takes about 20 minutes on some 30 runners, so each stage runs only what no
other stage has done:

| Stage | Release workflow |
|---|---|
| Pull request into `staging` | A dry run only when it changes the release pipeline (`tools/release`, `tools/build`, `release.yml`, `release-sign.yml`; not their tests). A version bump or a new dependency changes `bun.lock` and starts the workflow, which stops after `scope`. |
| Release pull request into `main` | One dry run of the tree to be released: two clean builds, the bundle and installer checks on every platform. Skipped when that tree already passed one (`release-passed-<tree>`). |
| Tag run, after the merge | Builds, checks, signs and attaches, always in full, because these are the files users get. It does not repeat `bun run verify` when CI passed on the same tree (`ci-passed-<tree>`); with no marker, or on a re-run, it does. |

A pull request into `main` starts a new dry run for each merge into `staging` while it is open, and
cancels the older one. Open it when the release is complete to spend one run on it.

## Workflows

| Workflow | Runs on | Skips |
|---|---|---|
| CI (`ci.yml`) | Pull requests into `staging` and `main`, pushes to `staging`, nightly, by hand | As above. Merges into `main` start no run, because the release pull request was checked on the same tree. |
| Release (`release.yml`) | `v*` tags, the release pull request, pull requests that change the release pipeline, nightly, by hand | [A release is rehearsed once](#a-release-is-rehearsed-once). No run repeats `bun run verify` on a tree CI passed. |
| LLM contract (`llm-contract.yml`) | Pushes to `staging` and pull requests that touch `packages/llm`, `packages/core`, `bun.lock` or the workflow; nightly; by hand | Path filters on the triggers, and a tree that already passed (`llm-contract-passed-<tree>`). |
| Ollama on Windows arm64 (`ollama-arm64.yml`, #76) | Pull requests that touch the workflow; by hand. No schedule: it downloads about 1.5 GB | Path filter on the pull request trigger. |
| Evaluation, GPU tuning, platform spike | By hand only: no model-backed run starts on a schedule (#144), so none spends API quota unasked | Unchanged. |

**Nightly runs.** CI, Release and LLM contract run nightly on `main`, which changes only when a
release merges. A nightly run whose commit already passed a nightly run of the same workflow in
the last 7 days is skipped, so an unchanged `main` is still checked once a week. When the earlier
runs cannot be read, the run goes ahead.

**When a lookup fails** (changed files, markers, earlier runs), the run goes ahead: skipping is
only ever a saving, never a risk.
