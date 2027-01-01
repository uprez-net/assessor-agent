# Contributing

1. **Pick a task card.** Every piece of work is an issue labelled `task`, taken from the Phases section of [`docs/BUILD-SPEC.md`](docs/BUILD-SPEC.md). Start only when every task in its *Needs* row is merged.
2. **Read the rules.** [`AGENTS.md`](AGENTS.md) applies to humans and coding agents alike: no new dependencies, no network outside `packages/llm`, no plaintext client data on disk, crypto only in `packages/crypto`, SQL only in `packages/store`.
3. **Branch from `staging`.** Name branches `feat/<task-id>-<slug>` (for example `feat/p1-t1-crypto-primitives`).
4. **Keep it DRY and small.** One definition per concept, no file over 500 lines, imports as `@aa/<name>` across packages and `#src/<path>` inside one.
5. **Write tests with the code.** Unit tests, golden files for parsers and rules, fast-check property tests for codecs and parsers. Never skip or weaken a test.
6. **Update the docs with the change.** A new page needs a line in [`docs/README.md`](docs/README.md), which is also the [website](docs/website.md)'s menu. Tests compare [`docs/cli.md`](docs/cli.md) and [`docs/glossary.md`](docs/glossary.md) with the code.
7. **Run `bun run verify`** before you push.
8. **Open one pull request per task** into `staging`, titled `<type>(<package>): <summary> [<task id>]`, using the template. Keep it under about 400 lines of product code; split bigger tasks into numbered parts.
9. **Review.** CI must be green (a change to documentation alone skips CI's jobs, see [When CI runs](docs/ci.md)) and an independent reviewer must approve. The required reviewers per area are in the spec's [Review gates](docs/BUILD-SPEC.md#guardrails-for-coding-agents) table; changes labelled `security-gate` need a security-focused review as well. `main` only receives releases from `staging`, each carrying a changelog file that decides the version bump ([`changelog/README.md`](changelog/README.md)).

Commit messages follow Conventional Commits and cite requirement ids where they apply, for example `feat(rules): evidence register (FR-40) [P3-T4a]`.

Never put real client evidence, real client organisation names or classified material anywhere in the repo, issues or pull requests. Use the synthetic pack.
