# Troubleshooting

Find what you see below. If it isn't here, run `aa doctor` and read [Getting support](pilot-support.md), which
says how to report a problem without sharing client data.

## Installing

**Windows protected your PC, or macOS can't check the app.** The installers are not code-signed yet, so your
device doesn't recognise the publisher. Check the file first, then follow the steps for
[Windows](install-windows.md#3-run-it) or [macOS](install-macos.md#3-open-it).

**`aa` is not found after installing.** Open a new terminal. If that doesn't help, check your `PATH`: the
guide for your platform says where `aa` goes.

### `aa doctor` reports a failed check

`aa doctor` prints one line for each check, and exits with code 3 if one failed.

| Check | If it fails |
|---|---|
| `bundle` | The program does not match the release's checksums. Don't use it: download and check the installer again. `skipped` means there is no `SHA256SUMS` beside it, as when you run from source |
| `keychain` | The OS keychain did not answer. Unlock it or sign in again. You can work without it and type the passphrase each time |
| `sqlite` | Something is wrong with the program itself. Install it again |
| `permissions` | Other users can open your data folder. Run `aa doctor --fix-permissions` |
| `sandbox` | The process that reads files could not start. Security software may be blocking it: ask for `aa` to be allowed |
| `ocr` | The text reader failed its own test. Install `aa` again |
| `endpoint` | The model server did not answer, or its certificate was refused. See below |

## The model

**"Could not connect to the model server."** It isn't running, or is at another address. Start it, then check
the address and port: llama.cpp uses 8080, Ollama 11434 and vLLM 8000. `aa model test --engagement <id>` tries
it.

**A local server is refused because of a proxy.** `HTTP_PROXY` or a similar variable would send your
evidence through the proxy. Unset it, or add the server's address to `NO_PROXY`.

**"Plain http is only for a model server on this machine."** The server is on your network without TLS. Use
`https`, or accept the risk with `--insecure-lan` when you create the engagement.

**"Hosted model providers are refused for OS, P, S and TS engagements."** This can't be turned off. Use a
model on your own computer or network.

**"A hosted model provider needs --allow-hosted."** The engagement is non-classified, so it is allowed once you
agree. Add the option, or agree when the app asks.

**"The named environment variable holds no API key."** The variable isn't set where `aa` runs. A desktop app
started from the Start menu or the Dock doesn't see variables from your shell, so use the keychain there. See
[where the key is kept](providers.md#where-the-api-key-is-kept).

**HTTP 401, 403, 402 or 429.** The provider refused the key, the account has no credit, or you reached a rate
limit. `aa` waits and retries a short rate limit by itself. Lower `--parallel` if it keeps happening.

**"The model server did not answer in time", or everything is very slow.** The model is too big for the
machine, or is still loading. Try a smaller one: [Setting up a model server](model-setup.md#what-to-set-up)
matches sizes to machines.

## Answers and proposals

**Many controls are marked "needs assessor".** The evidence did not settle them, or quotes failed their check.
A small model does this often. Try a larger model, or decide them yourself.

**An answer is "partial", or withheld.** Some or all of what the model wrote did not pass its checks. What you
see did pass. Ask in other words, or search for the exact term.

**Ask can't find something you know is there.** Open the file under **Evidence** to check it was read. Then
search for an exact word from it. Scans and photos may have been misread.

**Search says it used keywords only.** There is no embeddings model, it can't be reached, or it has changed
since the index was built. Set one, or run `aa index rebuild`.

## Evidence

**A file "needs a look".** [Evidence](evidence.md#what-needs-a-look-means) explains each reason.

**"Evidence labelled above the engagement's classification cannot be ingested into it."** The classification
you gave the batch is higher than the engagement's. Correct it, or make an engagement at the right level.

**An import left documents out.** The collection record says why for each.
[Connectors](connectors.md) explains each mark.

## Opening an engagement

**"Unlock failed."** The passphrase, recovery code or keychain key is wrong. Passphrases are exact: check Caps
Lock and your keyboard's language. With a recovery code, use `aa unlock --recovery`, or choose the recovery
code in the apps. If both are lost, nobody can open it.

**"The engagement is open in another aa process."** Close the other window or terminal. Only one at a time can
change an engagement.

**"The engagement database was written by a newer version of aa."** Update `aa` on this computer.

**It locked by itself.** It does after 15 minutes without use. Change that in Settings, or with
`AA_IDLE_LOCK_MINUTES`.

**"A stored row was changed on disk", or an audit check says TAMPERED.** Something other than `aa` changed the
data folder, such as a sync tool or a restore. Stop work on it, keep the folder as it is, and compare it with a
backup.

## Exporting and sealing

**Some controls are undecided.** Decide them in Review, or export the decided ones only (`--partial`).

**The folder is refused.** It must not exist yet, and the folder above it must.

**A pack is "consistent, but NOT verified".** Nothing is wrong with it. There was no trusted key to check the
signature against. See [check a pack](outputs.md#check-a-pack).

## Updating

**"This copy of aa was not put here by an installer."** You unpacked an archive. Download the newer one and
[update by hand](updating.md#update-by-hand).

**"GitHub is limiting requests from this network."** Many people share your network address. Try again in an
hour, or download the installer yourself.

**"The release's signature does not verify."** Nothing was installed. Don't install that file by hand either.
[Report it](../SECURITY.md).

## It crashed

`aa` stops with exit code 3 and says where it saved a crash report. The report holds no client data and is sent
nowhere. [Getting support](pilot-support.md) says what is in it and how to pass it on.
