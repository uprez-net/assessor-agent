# Security policy

Assessor Agent is built to hold an assessed organisation's most sensitive material. Security reports are welcome and taken seriously.

## Reporting a vulnerability

Please **do not put vulnerability details in a public issue**. Use GitHub's private vulnerability reporting on this repository (Security tab, "Report a vulnerability") where it is enabled. If it is not, open an issue titled "Security contact request" with no details, and a maintainer will arrange a private channel. Include a description, the affected version or commit, and steps to reproduce using synthetic data only.

Never include real client evidence, engagement files, keys, passphrases, prompts or model replies in a report.

The output of `aa support` and `aa`'s crash reports hold no client data by design and may be attached; [`docs/pilot-support.md`](docs/pilot-support.md) lists everything they can contain. `aa` itself never sends a report anywhere.

## Scope

In scope: anything that lets client-derived data reach disk unencrypted, leave the machine, or appear in logs; ways around the parse sandbox or its limits; ways for evidence content to change tool permissions or outcomes (prompt injection); weaknesses in the key hierarchy, file or column encryption, or the audit chain.

Out of scope, as stated in the threat model: malware already running as the assessor's own user while an engagement is unlocked.

## Checking a download

The installers (`.msi`, `.pkg`, `.deb`, `.rpm`, `.apk`, `install.sh`) are **not code-signed yet**: there is no Authenticode or Apple Developer ID Installer certificate, so Windows and macOS report the publisher as unverified, and `pkgutil --check-signature` or `Get-AuthenticodeSignature` show no signature. Until they are signed, check every download against the release's `SHA256SUMS` and, when the release carries it, check `SHA256SUMS` itself with minisign:

```sh
minisign -Vm SHA256SUMS -x SHA256SUMS.minisig -P U0zzoYJGNULHmAfnC1Ve8FYRkVrNxa9ZXtF1l0rrO/y1vyVL/QBQNeXc
sha256sum --check --ignore-missing SHA256SUMS
```

That is the project's release key: minisign 2 (SLH-DSA), key id `98C742354682A1F3`. Verifying needs minisign 2.0 or later. `aa update` does both checks itself, with the same key built in, and installs nothing that fails them ([decision 0014](docs/decisions/0014-in-app-updates.md)).

`install.sh` also checks its own payload against a SHA-256 it carries and refuses to install on a mismatch. Once installers are signed, `docs/install.md` will show how to check the Authenticode signature (`Get-AuthenticodeSignature`) and the macOS signature and notarisation (`pkgutil --check-signature`, `spctl --assess --type install`). Report a download whose checksum does not match as a vulnerability.

## Design notes

The threat model is [`docs/threat-model.md`](docs/threat-model.md); the encryption design it describes is in [`docs/BUILD-SPEC.md`](docs/BUILD-SPEC.md) ("Data security and encryption specification"). Notes for the people who use `aa` are in [`docs/security-notes.md`](docs/security-notes.md). `aa` is not certified or accredited by ASD or anyone else.
