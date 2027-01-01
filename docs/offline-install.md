# Installing Assessor Agent offline

This guide ships at the top of the offline bundle as `INSTALL.md` (in the repository it is
`docs/offline-install.md`). It covers checking the bundle, installing `aa` on a machine with no
network, and proving the install with `aa doctor --offline`. Setting up the model server is in
`MODEL-SETUP.md`, next to this file.

On a machine that can run an installer, `INSTALLERS.md` (next to this file) is shorter: each
release has an installer per platform that does the steps below and opens `aa setup`. The
installers are unsigned for now, so your device may not trust them. This guide stays the way to install on an air-gapped machine or
from an archive.

Nothing in the bundle reaches the network. `aa` never downloads anything; the OCR engine and its
English language data are compiled into each binary.

## What is in the bundle

| Path | What it is |
|---|---|
| `INSTALL.md` | This guide |
| `MODEL-SETUP.md` | How to set up llama.cpp `llama-server` (the default) or Ollama, offline |
| `PROVIDERS.md` | Pointing `aa` at a model server, the refusals you may meet, and the opt-in hosted providers (NC only) |
| `bun-<target>/aa` (`aa.exe` on Windows) | The binary for one platform; one folder per target, below |
| `bun-<target>/aa.map` | Its source map, for reading crash stack traces; not needed to run |
| `SHA256SUMS` | SHA-256 of every file in the bundle |
| `SHA256SUMS.minisig` | minisign signature of `SHA256SUMS` (signed releases only) |
| `SHA256SUMS.reproducible` | Checksums of the unsigned build, for rebuilding the release yourself |
| `sbom.cdx.json` | CycloneDX software bill of materials |
| `LICENCES.md` | Licence report: every third-party package, embedded data and licence texts |
| `LICENCE-<id>.txt` | Full text of each licence the report lists under Licence texts |
| `third-party/<package>@<version>/` | Each shipped package's own licence and notice files |

| Folder | Platform |
|---|---|
| `bun-linux-x64` | Linux, x86-64, glibc |
| `bun-linux-arm64` | Linux, ARM64, glibc |
| `bun-darwin-x64` | macOS, Intel |
| `bun-darwin-arm64` | macOS, Apple silicon |
| `bun-windows-x64` | Windows, x86-64 |
| `bun-windows-arm64` | Windows, ARM64 |
| `bun-linux-x64-musl` | Linux, x86-64, musl (Alpine) |
| `bun-linux-arm64-musl` | Linux, ARM64, musl (Alpine) |

The first six are the supported platforms; the two musl builds are for Alpine-style servers.

## 1. Check the bundle on a connected machine

Do this where you downloaded the bundle, before you copy it to the offline machine.

1. Check the signature of `SHA256SUMS` with minisign 2.0 or later and the project's public key
   (published in the project's `SECURITY.md`). Releases are signed with a post-quantum SLH-DSA key,
   which minisign 0.12 and earlier cannot verify:

   ```sh
   minisign -Vm SHA256SUMS -x SHA256SUMS.minisig -P U0zzoYJGNULHmAfnC1Ve8FYRkVrNxa9ZXtF1l0rrO/y1vyVL/QBQNeXc
   ```

   It must print `Signature and comment signature verified`. A bundle without
   `SHA256SUMS.minisig` is a test build, not a release; do not use it for an engagement.

2. Check every file against `SHA256SUMS`. Linux:

   ```sh
   sha256sum --check --strict SHA256SUMS
   ```

   macOS:

   ```sh
   shasum -a 256 --check SHA256SUMS
   ```

   Windows (PowerShell), from the bundle folder:

   ```powershell
   foreach ($line in Get-Content SHA256SUMS) {
     $hash, $path = $line -split "  ", 2
     $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
     if ($actual -ne $hash) { throw "checksum mismatch: $path" }
     "OK  $path"
   }
   ```

   Every line must say OK.

3. Copy the bundle, or only `SHA256SUMS` and the folder for your platform, to removable media.

## 2. Check the files again on the offline machine

Removable media can be swapped or corrupted, so check again after copying. Run these from the
folder that holds `SHA256SUMS`, with your platform's folder name.

Linux:

```sh
grep ' bun-linux-x64/' SHA256SUMS | sha256sum --check --strict
```

macOS:

```sh
grep ' bun-darwin-arm64/' SHA256SUMS | shasum -a 256 --check
```

Windows (PowerShell):

```powershell
$target = "bun-windows-x64"
foreach ($line in Get-Content SHA256SUMS) {
  $hash, $path = $line -split "  ", 2
  if (-not $path.StartsWith("$target/")) { continue }
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
  if ($actual -ne $hash) { throw "checksum mismatch: $path" }
  "OK  $path"
}
```

Every line must say OK. If one does not, do not install: copy the bundle again.

## 3. Install

Keep the platform folder and `SHA256SUMS` side by side, as they are in the bundle. `aa doctor`
finds `SHA256SUMS` one folder above the binary and checks the binary against it. Run `aa` from
that folder (add it to `PATH`) rather than copying the binary elsewhere; a copy elsewhere still
runs, but `aa doctor` then reports the bundle check as skipped.

### Linux

```sh
sudo mkdir -p /opt/assessor-agent
sudo cp -R SHA256SUMS bun-linux-x64 /opt/assessor-agent/
sudo chmod 755 /opt/assessor-agent/bun-linux-x64/aa
echo 'export PATH="/opt/assessor-agent/bun-linux-x64:$PATH"' >> ~/.profile
```

Use `bun-linux-arm64` on ARM64. Release archives keep the executable bit; files copied from a
workflow artefact or some removable media lose it, which is what `chmod` restores.

On Alpine use the `-musl` folder. The binary needs the C++ runtime: install `libstdc++` and
`libgcc` from your offline package mirror (`apk add libstdc++ libgcc`).

### macOS

```sh
sudo mkdir -p /opt/assessor-agent
sudo cp -R SHA256SUMS bun-darwin-arm64 /opt/assessor-agent/
sudo chmod 755 /opt/assessor-agent/bun-darwin-arm64/aa
xattr -d com.apple.quarantine /opt/assessor-agent/bun-darwin-arm64/aa 2>/dev/null || true
echo 'export PATH="/opt/assessor-agent/bun-darwin-arm64:$PATH"' >> ~/.zprofile
```

Use `bun-darwin-x64` on an Intel Mac. Release binaries are not signed with a Developer ID or notarised
yet, so macOS refuses to run a file marked as downloaded (quarantined). The `xattr` line removes that
mark. Only do this after the checksum and signature checks above passed: they are what shows that the
file is the project's.

**Intel Macs and the keychain.** Until releases are signed with a Developer ID, `bun-darwin-x64/aa`
carries a signature that no longer matches it, and macOS can refuse it the keychain. `aa` still works and
asks for the passphrase each time. To use the keychain, sign your copy yourself
(`codesign --force --sign - aa`, in the binary's folder). That changes the file, so `aa doctor` then
reports the bundle check as failed, which is expected. Apple silicon is not affected.

### Windows

In PowerShell, from the bundle folder:

```powershell
$dest = Join-Path $env:LOCALAPPDATA "Programs\assessor-agent"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Recurse -Force SHA256SUMS, bun-windows-x64 $dest
Get-ChildItem -Recurse $dest | Unblock-File
$bin = Join-Path $dest "bun-windows-x64"
[Environment]::SetEnvironmentVariable("Path", "$bin;" + [Environment]::GetEnvironmentVariable("Path", "User"), "User")
```

Use `bun-windows-arm64` on ARM64. `Unblock-File` removes the downloaded-file mark that would make
SmartScreen ask online. Open a new terminal for the new `Path` to apply.

## 4. Verify the install

With networking off (cable out, Wi-Fi off, or the machine's own offline policy):

```sh
aa --version
aa doctor --offline
```

`aa --version` prints the release version. `aa doctor --offline` must show:

| Check | Expected |
|---|---|
| `bundle` | `ok`: the binary matches its line in the bundle's `SHA256SUMS` |
| `keychain` | `ok` on macOS and Windows; on Linux `skipped` without a Secret Service, when each unlock asks for the passphrase |
| `sqlite` | `ok`: the settings the engagement database needs and STRICT tables work |
| `permissions` | `ok`: nothing in the data folder is open to other users (`skipped` on Windows); if it fails, `aa doctor --fix-permissions` narrows them to owner only |
| `sandbox` | `ok`: the parse worker starts in its sandbox |
| `ocr` | `ok`: the self-test image is read with the embedded English data |
| `endpoint` | `skipped (--offline)` |

Any `failed` line makes `aa doctor` exit with code 3; `aa doctor --offline --json` prints the same
report as JSON.

To prove on Linux that nothing needs the network, run the check with no network at all:

```sh
unshare --user --map-root-user --net aa doctor --offline
```

Where unprivileged user namespaces are turned off (Ubuntu 24.04 by default), use
`sudo unshare --net "$(command -v aa)" doctor --offline` instead.

The release workflow runs steps 2 and 4 on each of the six platforms and both musl builds with
networking blocked (`unshare` on Linux, a `pf` rule on macOS that drops all traffic from the user
running `aa`, an outbound firewall rule on Windows, an `alpine:3` container with `--network none`
for musl) before it signs `SHA256SUMS`.

## 5. Next steps

- Set up a model server: `MODEL-SETUP.md`.
- Data lives in the data root shown by `aa doctor` (`AA_DATA_DIR` or `--data-dir` moves it).
- To report a problem, run `aa support` and follow `SUPPORT.md`; it holds no client data and
  nothing is sent for you.
- The optional desktop app comes only with the installers, not in this bundle's archives: see
  `INSTALLERS.md` ("The desktop app (optional)"). It needs no network either; it runs the same `aa`.

## Licences

`LICENCES.md` lists every third-party package in the binary with its licence. The full text of
each licence listed under Licence texts ships as `LICENCE-<id>.txt`, and every package's own
licence and notice files, with their copyright lines, are under `third-party/`. The binary embeds
the Bun runtime (MIT), which statically links JavaScriptCore and WebKit (LGPL-2).
