# Decision records

One file per decision, numbered in order (`0001-platform-spike.md`, ...). Each records the question, the options, what was decided, who decided, and the evidence.

- [0001](0001-platform-spike.md): Platform spike (P0-T5).
- [0002](0002-hosted-model-providers.md): hosted model providers as an opt-in trial mode.
- [0003](0003-sbom-from-lockfile.md): generate the SBOM from bun.lock instead of syft.
- [0004](0004-interactive-app.md): one interactive app (`aa tui`) over the existing commands.
- [0005](0005-repo-check-hardening.md): repo check hardening, the spawn policy and accepted risks (Phase 8).
- [0006](0006-phase-9-hardening.md): case folding, row replay detection, the rollback anchor and the single-writer lock (Phase 9).
- [0007](0007-parse-os-limits.md): OS memory limits on the parse worker and the `bun:ffi` exception for the Windows Job Object (Phase 9).
- [0008](0008-phase-10-followups.md): guards, rules, search and memory follow-ups (Phase 10).
- [0009](0009-installers.md): one-shot installers for every platform, unsigned for now, and `aa setup` (Phase 13).
- [0010](0010-desktop-app.md): a desktop app (Tauri, React) over the `aa` binary as a sidecar, and the P6 amendment for it (Phase 14).
- [0011](0011-answers-providers-ingest.md): answers in parts (ask@4), provider model lists, embedding profiles and a forced index rebuild, richer ingestion, and lucide-react (v0.5.0).
- [0012](0012-ism-december-2026-and-ssp-annex.md): the December 2026 ISM release beside September, ASD's SSP annex template read and written, and one assessment degree per assessment (#225).
- [0013](0013-desktop-design-system.md): the desktop app's design system on shadcn/ui and Tailwind, compiled with no native binary and with the content security policy unchanged (#289, #292).
- [0014](0014-in-app-updates.md): checking GitHub for a newer version when asked, and installing it from the app after checking its signature (Amendment A7).
- [0015](0015-connectors.md): connectors that collect evidence, read-only, from GitHub, Vercel, AWS, Google Cloud and Azure (Amendment A8, #303).
- [0016](0016-vercel-runtime-logs.md): Vercel runtime logs, read only when their own switch is turned on, with no visitor addresses (#318).
- [0017](0017-website.md): the website on GitHub Pages, built from `docs/` and the releases by a small tool with no new package.
