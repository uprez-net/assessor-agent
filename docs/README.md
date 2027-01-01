# Documentation

Everything about Assessor Agent (`aa`) in one place: what it does, how to install it, how to run an
assessment with it, and how it is built. The same pages are on the
[project website](https://uprez-net.github.io/assessor-agent/docs/), with search.

New here? Read [What it does](overview.md), install it with the guide for your computer, then follow
[Getting started](getting-started.md).

This page is also the website's menu: each heading below is a group and each line is a page.

## Start here

- [What it does](overview.md): what Assessor Agent is for, how an assessment flows through it, and what it never does.
- [Getting started](getting-started.md): from download to a first checked answer, in about half an hour.
- [Glossary](glossary.md): the words the app uses, in plain English.

## Install

- [Choosing an installer](install.md): every file a release ships, how to check it, and silent installs.
- [Windows](install-windows.md): the `.msi`, the SmartScreen warning, and removing it.
- [macOS](install-macos.md): the `.pkg`, the Gatekeeper warning, and removing it.
- [Linux](install-linux.md): `.deb`, `.rpm`, `.apk` and the `install.sh` that needs no root.
- [Offline and air-gapped machines](offline-install.md): checking and installing the archive with no network.
- [Updating and removing](updating.md): `aa update`, upgrading by hand, uninstalling, and erasing data.

## Models

- [Setting up a model server](model-setup.md): llama.cpp, Ollama and vLLM, including offline.
- [Model providers](providers.md): pointing `aa` at a server or a hosted API, keys, and every refusal.
- [GPU tuning](gpu-tuning.md): running the evaluation on a GPU server.

## Using it

- [The desktop app](desktop.md): an assessment step by step with pictures, then each screen in full.
- [The terminal app](tui.md): `aa tui`, its commands and its keys.
- [Command reference](cli.md): every `aa` command, option, environment variable and exit code.
- [Evidence](evidence.md): which files it reads, the limits, and what each status means.
- [Connectors](connectors.md): importing from GitHub, Vercel, AWS, Google Cloud and Azure.
- [Mapping, gaps and review](analysis-and-review.md): from evidence to a decided outcome for each control.
- [Exports, seals and the audit log](outputs.md): what you hand over, and how anyone can check it.

## Help

- [Troubleshooting](troubleshooting.md): what each common message means and what to do.
- [Getting support](pilot-support.md): reporting a problem without sharing client data.
- [Pilot checklist](pilot-checklist.md): what to agree before a pilot.

## Security

- [Security notes for assessors](security-notes.md): what `aa` does to protect client data and what it leaves to you.
- [Threat model](threat-model.md): each threat, the control against it and where it is in the code.
- [Security sign-off](security-signoff.md): the review checklist and its state.
- [Reporting a vulnerability](../SECURITY.md): how to report privately, and the release signing key.
- [AI usage policy template](ai-usage-policy-template.md): a starting point for your firm and your client.
- [ASD templates](asd-templates.md): the ASD documents the exports follow, and where they differ.

## Building it

- [Contributing](../CONTRIBUTING.md): how work is planned, reviewed and merged.
- [Rules for coding agents](../AGENTS.md): the rules every change follows, human or not.
- [Build specification](BUILD-SPEC.md): the source of truth for how the product is built.
- [Product requirements](PRD.md): what the product must do.
- [Implementation plan](IMPLEMENTATION-PLAN.md): why TypeScript on Bun, and the milestones.
- [When CI runs](ci.md): which checks run for which change.
- [Release pipeline](release.md): how a release is built, signed and published.
- [The website](website.md): how this site is built and published.
- [Changelog](../changelog/README.md): how release notes are written and versions chosen.
- [Decision records](decisions/README.md): each decision, the options and the reasons.

## Checks by people

- [Security recheck, 23 December 2026](checks/security-signoff-recheck-2026-12-23.md): the evidence for the security sign-off.
- [Terminal and keychain checklist](checks/terminal-keychain-checklist.md): checks that need a person at a real machine.
- [Word test](checks/word-test-instructions.md): opening the report draft in Word.
