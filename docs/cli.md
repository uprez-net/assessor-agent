# Command reference

Every `aa` command, its options and what it returns. `aa <command> --help` prints the same in your terminal.

Running `aa` with no command opens [the terminal app](tui.md), where each of these has a form. The commands are
for quick jobs and scripts.

## Shared options

| Option | What it does |
|---|---|
| `--engagement <id>` | Which engagement to work on. `aa init` prints the id, and the apps list them |
| `--data-dir <path>` | Use another data folder, in place of `AA_DATA_DIR` or the platform's usual one |
| `--json` | Print the result, or the error, as JSON |
| `-h, --help` | Print the command's help |

Dates are `YYYY-MM-DD`. A control is written like `ISM-0580`. `aa --version` prints the version.

## Classifications

`--class` and `--label` take `NC` (non-classified), `OS` (OFFICIAL: Sensitive), `P` (PROTECTED), `S` (SECRET) or
`TS` (TOP SECRET).

## Exit codes

| Code | Means |
|---|---|
| 0 | It worked |
| 1 | Something you can fix: a bad option, a missing file, an engagement open elsewhere, or a check that was only "consistent" |
| 2 | Refused for security: a wrong passphrase, a hosted model on a classified engagement, or evidence of tampering |
| 3 | An internal error, or a failed `aa doctor` check |

## Environment variables

| Variable | What it does |
|---|---|
| `AA_DATA_DIR` | The data folder, when `--data-dir` is not given |
| `AA_PASSPHRASE_FILE` | A file holding the passphrase, for scripts. It must be yours, with mode 0600. Remove it when you are done |
| `AA_IDLE_LOCK_MINUTES` | Minutes without use before the apps and the review screen lock: 1 to 1,440, 15 by default |
| `AA_UPDATE_CHECK` | Set to `1` to have the terminal app look for a newer version when it starts |

Variables for API keys have names you choose, or the provider's usual one. See
[where the key is kept](providers.md#where-the-api-key-is-kept).

## Unlocking

Commands that read an engagement unlock it for that one command and lock it again at the end. They try the OS
keychain first, then `AA_PASSPHRASE_FILE`, then ask for the passphrase.

## Engagements

### `aa init`

Create an engagement: name, classification, ISM release, endpoint, model, passphrase.

```text
aa init [options]
```

Without options it asks each question at the terminal. It prints the engagement's id, the recovery code (once) and the audit public key. Record the last two away from this computer.

```sh
aa init --name "Example system 2026" --class NC
aa init --name "Example system 2026" --class P --provider ollama --model <model> --endpoint http://127.0.0.1:11434/v1
```

| Option | What it does |
|---|---|
| `--name <name>` | Engagement name (stored encrypted) |
| `--class <classification>` | System classification. One of `NC`, `OS`, `P`, `S`, `TS` |
| `--ism <version>` | ISM release to pin (default: newest bundled) |
| `--endpoint <url>` | Local model server base URL (default: http://127.0.0.1:8080/v1) |
| `--insecure-lan` | Allow plain http to a model server on the LAN (audited) |
| `--provider <id>` | Chat model provider (default: the local server; hosted needs NC). One of `llama-cpp`, `ollama`, `vllm`, `openai`, `anthropic`, `gemini`, `openrouter`, `vercel-gateway`, `openai-compatible` |
| `--model <name>` | Model name as the provider spells it |
| `--base-url <url>` | Base URL (default: the provider's own; needed for openai-compatible) |
| `--key-env <var>` | Environment variable that holds the API key, read at run time |
| `--allow-hosted` | Allow a hosted provider (NC engagements only; printed as a warning and audited) |
| `--no-recovery` | Make no recovery key (not recommended) |

Also takes `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa unlock`

Open the engagement keys, check the audit log, and record the unlock.

```text
aa unlock [options]
```

Every command that needs the keys unlocks the engagement by itself. Use this to check that a passphrase or recovery code works, and that the audit log is sound.

| Option | What it does |
|---|---|
| `--recovery` | Unlock with the recovery code instead of the keychain or passphrase |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa lock`

Close the engagement keys (no aa process keeps them once its command ends).

```text
aa lock [options]
```

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa destroy`

Erase an engagement's keys and files on this device; keep a signed record.

```text
aa destroy [options]
```

Cannot be undone. It needs the passphrase or the recovery code; the keychain alone is not enough. See [Erase your data](updating.md#erase-your-data).

| Option | What it does |
|---|---|
| `--yes` | Do not ask to confirm (needed when there is no terminal) |
| `--recovery` | Unlock with the recovery code instead of the passphrase |
| `--public-key <base64>` | The engagement's audit public key from a trusted copy (aa init printed it); needed to finish an interrupted destroy where no OS keychain pins it |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

## Models

### `aa model`

Choose, list or test the chat and embeddings models.

#### `aa model set`

Choose the model for one role; hosted providers need --allow-hosted (NC only).

```text
aa model set [options]
```

Without `--model` at a terminal, it lists the provider's models to choose from. See [Model providers](providers.md).

```sh
aa model set --engagement <id> --provider ollama --role embeddings --model qwen3-embedding:0.6b
```

| Option | What it does |
|---|---|
| `--provider <id>` | Model server or hosted provider. One of `llama-cpp`, `ollama`, `vllm`, `openai`, `anthropic`, `gemini`, `openrouter`, `vercel-gateway`, `openai-compatible` |
| `--role <role>` | Which model to set. One of `chat`, `embeddings` (default: `chat`) |
| `--model <name>` | Model name as the provider spells it |
| `--base-url <url>` | Base URL (default: the provider's own; needed for openai-compatible) |
| `--key-env <var>` | Environment variable that holds the API key, read at run time |
| `--allow-hosted` | Allow a hosted provider (NC engagements only; printed as a warning and audited) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa model list`

Show the chat and embeddings models in force (never a key).

```text
aa model list [options]
```

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa model test`

Send one tiny synthetic call to a model; report latency and model id.

```text
aa model test [options]
```

| Option | What it does |
|---|---|
| `--role <role>` | Which model to test. One of `chat`, `embeddings` (default: `chat`) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa model forget-key`

Remove the API key the OS keychain holds for a role's provider (audited).

```text
aa model forget-key [options]
```

| Option | What it does |
|---|---|
| `--role <role>` | Whose key to remove. One of `chat`, `embeddings` (default: `chat`) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa model defaults`

Show the recommended model and prompt per hardware tier, and why.

```text
aa model defaults [options]
```

Also takes `--json` ([shared options](#shared-options)).

## Evidence

### `aa ingest`

Take a folder or file of evidence into the engagement, encrypted and parsed.

```text
aa ingest <path> [options]
```

```sh
aa ingest ./from-client --engagement <id> --from "Client ISSO" --parse-workers 4
```

See [Evidence](evidence.md) for the file types and limits.

| Option | What it does |
|---|---|
| `<path>` | The evidence folder or file (originals are only read, never changed) |
| `--label <classification>` | Classification of this evidence (default: the engagement's). One of `NC`, `OS`, `P`, `S`, `TS` |
| `--from <supplier>` | Who supplied the evidence, such as the client's ISSO |
| `--include-hidden` | Also take files and folders whose names start with a dot |
| `--no-embed` | Leave the new chunks for the first search to embed (default: embed them now, if an embeddings model is set) |
| `--parallel <n>` | Model requests at once, 1 to 16 (default 1; up to the server's slots) |
| `--parse-workers <n>` | Files read and parsed at once, 1 to 8 (default 1, within the 600 MB memory budget; each more adds up to 350 MB) |
| `--recovery` | Unlock with the recovery code instead of the keychain or passphrase |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa search`

Search the engagement's evidence by keyword and meaning, with citations.

```text
aa search <query...> [options]
```

```sh
aa search 'restore test' --engagement <id> --limit 20
```

| Option | What it does |
|---|---|
| `<query>` | Words to find; "quoted words" must appear together |
| `--limit <n>` | How many hits to show, 1 to 100 (default: `10`) |
| `--any` | Find chunks with any of the words, not all of them |
| `--keyword-only` | Search by keyword alone, without the embedding model |
| `--recovery` | Unlock with the recovery code instead of the keychain or passphrase |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa index`

Manage the engagement's search index.

#### `aa index rebuild`

Embed every chunk again with the configured embeddings model.

```text
aa index rebuild [options]
```

Run it after you change the embeddings model.

| Option | What it does |
|---|---|
| `--parallel <n>` | Model requests at once, 1 to 16 (default 1; up to the server's slots) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

## Controls and rules

### `aa controls`

ISM controls of the pinned release.

#### `aa controls list`

List the controls in scope for a classification.

```text
aa controls list [options]
```

Needs no engagement.

```sh
aa controls list --class P --json
```

| Option | What it does |
|---|---|
| `--class <classification>` | System classification. One of `NC`, `OS`, `P`, `S`, `TS` |
| `--ism <version>` | ISM release to use (default: newest bundled) |

Also takes `--json` ([shared options](#shared-options)).

#### `aa controls diff`

Show which controls changed between two bundled ISM releases.

```text
aa controls diff [options]
```

| Option | What it does |
|---|---|
| `--from <version>` | The older release |
| `--to <version>` | The newer release (default: newest bundled) |
| `--engagement <id>` | Report from this engagement's pinned release, and audit it |

Also takes `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa controls scope`

Mark controls in or out of scope.

##### `aa controls scope set`

Mark a control of the engagement's baseline in or out of scope, with a reason.

```text
aa controls scope set <ism-id> <scope> [options]
```

```sh
aa controls scope set ISM-1507 out --engagement <id> --reason "No privileged remote access"
```

| Option | What it does |
|---|---|
| `<ism-id>` | Control id, for example ISM-1507 |
| `<scope>` | In or out: `in`, `out` |
| `--reason <text>` | Why, as the CAF asks (kept encrypted) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

##### `aa controls scope list`

List the controls marked in or out of scope, with their reasons.

```text
aa controls scope list [options]
```

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa rules`

The settings of the deterministic rules.

#### `aa rules set`

Set the rules' settings for the engagement.

```text
aa rules set [options]
```

Each `<file>` is JSON. [Rule settings](analysis-and-review.md#rule-settings) shows the shape of each.

| Option | What it does |
|---|---|
| `--assessment-date <date>` | FR-41 the day of the assessment |
| `--unset <setting...>` | Remove these settings. One of `assessmentDate`, `expectedDocuments`, `scope`, `columnMappings`, `lintRules`, `houseStyle`, `interviews`, `justifications` |
| `--expected-documents <file>` | FR-41 expected documents: [{ documentId, title }] |
| `--scope <file>` | FR-43 controls in scope (default: the classification's baseline): [ISM ids] |
| `--column-mappings <file>` | FR-42 confirmed column mappings: [{ path, columns }] |
| `--lint-rules <file>` | FR-48 the firm's lint rule set: { severities, checks } |
| `--house-style <file>` | FR-47 the firm's house style: { templates } |
| `--interviews <file>` | FR-46 interview questions: [{ role, question, ismIds, bring }] |
| `--justifications <file>` | FR-47 justification requests: [{ ismId, outcome, values }] |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa rules show`

Print the rules' settings for the engagement.

```text
aa rules show [options]
```

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

## Assessing

### `aa map`

Propose an outcome for each control from the evidence, citing it.

```text
aa map [options]
```

```sh
aa map --engagement <id> --control ISM-0580
```

| Option | What it does |
|---|---|
| `--control <ism-id>` | Map only this control (repeat for more; default: every control in scope) |
| `--parallel <n>` | Model requests at once, 1 to 16 (default 1; up to the server's slots) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa gaps`

Find gaps, draft requests for information and propose for the gaps' controls.

```text
aa gaps [options]
```

```sh
aa gaps --engagement <id> --rules-only --out gaps.xlsx
```

| Option | What it does |
|---|---|
| `--rules-only` | Run the deterministic rules alone, with no model |
| `--limit <n>` | The most controls the model proposes for, 1 to 100 (default: `10`) |
| `--as-of <date>` | The day of the RFI chase list (default: today) |
| `--out <file>` | Write the output's view to this new file: .md for Markdown, .xlsx for Excel |
| `--parallel <n>` | Model requests at once, 1 to 16 (default 1; up to the server's slots) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa ask`

Answer a question from the engagement's evidence, with citations.

```text
aa ask <question...> [options]
```

```sh
aa ask --engagement <id> --as-of 2026-11-30 "Which policies are past their review date?"
```

With `--json`, `sourceLocation` holds where each quote is in the source, and `span` its offsets within a chunk.

| Option | What it does |
|---|---|
| `<question>` | The question |
| `--as-of <date>` | Assessment cutoff (YYYY-MM-DD); default: the engagement's assessment date, else today |
| `--parallel <n>` | Model requests at once, 1 to 16 (default 1; up to the server's slots) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa review`

Review the proposals: accept, edit or reject each, keyboard only.

```text
aa review [options]
```

Opens the [review screen](tui.md#reviewing-proposals). It needs a terminal.

| Option | What it does |
|---|---|
| `--assessor <name>` | Your name, recorded with each decision; without it, aa asks |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa rfi`

The engagement's requests for information.

#### `aa rfi list`

Print the log and chase list.

```text
aa rfi list [options]
```

| Option | What it does |
|---|---|
| `--as-of <date>` | The day of the chase list (default: today) |
| `--out <file>` | Write the output's view to this new file: .md for Markdown, .xlsx for Excel |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa rfi add`

Raise a request, or those drafted from the gaps.

```text
aa rfi add [options]
```

```sh
aa rfi add --engagement <id> --question "Please supply the 2026 restore test." --control ISM-1515
```

| Option | What it does |
|---|---|
| `--question <text>` | The request, in your words |
| `--control <id>` | A control the answer would resolve (repeat for more) |
| `--from-gaps` | Raise every request aa gaps drafts that is not raised yet |
| `--due <date>` | When the client agreed to answer by |
| `--raised <date>` | The day it is raised (default: today) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa rfi answer`

Record the client's answer to a request.

```text
aa rfi answer <number> [options]
```

| Option | What it does |
|---|---|
| `<number>` | The request's number, RFI-001 on |
| `--answer <text>` | The answer, in your words or the client's |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa rfi close`

Close a request.

```text
aa rfi close <number> [options]
```

| Option | What it does |
|---|---|
| `<number>` | The request's number, RFI-001 on |
| `--answer <text>` | The answer, if it was not recorded yet |
| `--on <date>` | The day it closed (default: today) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa memory`

Manage the engagement's memory.

#### `aa memory add`

Add a note, house-style rule or RFI answer to memory.

```text
aa memory add [options]
```

| Option | What it does |
|---|---|
| `--kind <kind>` | Note, style or rfi (default: `note`) |
| `--control <ism-id>` | An ISM control the item is about, such as ISM-1690 (repeat for more) |
| `--text <text>` | The item's text; without it, aa asks for it at the terminal |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa memory list`

List the items in memory, oldest first.

```text
aa memory list [options]
```

| Option | What it does |
|---|---|
| `--kind <kind>` | Only items of this kind |
| `--control <ism-id>` | Only items about this control (repeat for more) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa memory search`

Search memory by keyword and meaning.

```text
aa memory search <query...> [options]
```

| Option | What it does |
|---|---|
| `<query>` | Words to find; "quoted words" must appear together |
| `--limit <n>` | How many hits to show, 1 to 100 (default: `10`) |
| `--any` | Keyword matches need any of the words, not all (a hybrid search also ranks items by meaning) |
| `--keyword-only` | Search by keyword alone, without the embedding model |
| `--kind <kind>` | Only items of this kind |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa memory edit`

Change an item's text or controls.

```text
aa memory edit <item-id> [options]
```

| Option | What it does |
|---|---|
| `<item-id>` | The memory item's id |
| `--text <text>` | The new text |
| `--control <ism-id>` | The controls it is about, replacing the old (repeat) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa memory delete`

Delete an item from memory (audited).

```text
aa memory delete <item-id> [options]
```

| Option | What it does |
|---|---|
| `<item-id>` | The memory item's id |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

## Outputs

### `aa export`

Build the controls matrix and report draft from assessor decisions; with --out, write them out.

```text
aa export [options]
```

```sh
aa export --engagement <id> --degree Focused --out ./report
```

See [Exports, seals and the audit log](outputs.md).

| Option | What it does |
|---|---|
| `--out <folder>` | A new folder for the exports in clear (its parent must exist) |
| `--partial` | Export the decided controls even though some in scope are undecided |
| `--degree <degree>` | The assessment's degree, stated in the report draft. One of `Basic`, `Focused`, `Comprehensive` |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa seal`

Seal an engagement into a signed pack, or check a pack offline.

#### `aa seal create`

Write the exports, the audit trail and a signed manifest to a new folder.

```text
aa seal create [options]
```

| Option | What it does |
|---|---|
| `--out <folder>` | A new folder for the sealed pack (its parent must exist) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa seal verify`

Check a sealed pack offline: its signature and every file in it.

```text
aa seal verify <folder> [options]
```

Exits 0 for intact, 1 for consistent but not verified, 2 for tampered.

| Option | What it does |
|---|---|
| `<folder>` | The sealed pack's folder |
| `--public-key <base64>` | The engagement's audit public key from a trusted copy (aa init printed it) (default: the key aa init pinned in the OS keychain); with neither, the manifest's own key is used and the best verdict is 'consistent' (exit 1) |

Also takes `--json` ([shared options](#shared-options)).

### `aa audit`

The engagement's signed audit log.

#### `aa audit verify`

Check the audit log's hash chain and signed head, offline and without unlocking.

```text
aa audit verify [options]
```

Exits 0 for intact, 1 for consistent but not verified, 2 for tampered. See [the audit log](outputs.md#the-audit-log).

| Option | What it does |
|---|---|
| `--public-key <base64>` | The engagement's audit public key from a trusted copy (aa init printed it) (default: the key aa init pinned in the OS keychain); with neither, the seal's own key is used and the best verdict is 'consistent' (exit 1) |
| `--expect-head <entries>:<hash>` | A head recorded earlier, outside the data folder; a log that does not reach it is tampered |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

#### `aa audit export`

Write the audit trail, decrypted, as JSON Lines to a new file.

```text
aa audit export [options]
```

| Option | What it does |
|---|---|
| `--out <file>` | A new file for the trail (its folder must exist) |

Also takes `--engagement`, `--data-dir`, `--json` ([shared options](#shared-options)).

## This computer

### `aa setup`

Guided first-run setup: model server, models, keychain and an offline doctor run.

```text
aa setup [options]
```

```sh
aa setup --non-interactive --endpoint http://127.0.0.1:8080/v1 --chat-model <name>
```

It stores nothing. See [Setup](install.md#3-aa-setup).

| Option | What it does |
|---|---|
| `--non-interactive` | Ask nothing: check the answers from the flags or --from |
| `--provider <id>` | Model server or hosted provider (default: llama-cpp). One of `llama-cpp`, `ollama`, `vllm`, `openai`, `anthropic`, `gemini`, `openrouter`, `vercel-gateway`, `openai-compatible` |
| `--endpoint <url>` | The model server's base URL (default: the provider's usual one) |
| `--chat-model <name>` | The chat model, as the server names it |
| `--embeddings-model <name>` | The embeddings model, as the server names it |
| `--from <file>` | A JSON file of answers: provider, endpoint, chatModel, embeddingsModel |
| `--allow-hosted` | Allow a hosted provider (NC engagements only; printed as a warning and audited) |

Also takes `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa doctor`

Check the bundle, platform, keychain, SQLite, folder permissions, parse sandbox, OCR and model endpoint.

```text
aa doctor [options]
```

Exits 3 when a check fails. [Troubleshooting](troubleshooting.md#aa-doctor-reports-a-failed-check) explains each check.

| Option | What it does |
|---|---|
| `--offline` | Skip every check that would use the network |
| `--engagement <id>` | Engagement id: also show its model providers (unlocks it) |
| `--fix-permissions` | First narrow data folder paths other users can open to owner only |

Also takes `--data-dir`, `--json` ([shared options](#shared-options)).

### `aa support`

Prepare an issue report with no client data; nothing is sent.

```text
aa support [options]
```

See [Getting support](pilot-support.md).

| Option | What it does |
|---|---|
| `--out <path>` | Save the report to a new file instead of printing it |

Also takes `--json`, `--data-dir` ([shared options](#shared-options)).

### `aa update`

Check GitHub for a newer version, show what changed, and install it.

```text
aa update [options]
```

See [Updating and removing](updating.md).

| Option | What it does |
|---|---|
| `--check` | Only show what is new; install nothing |
| `--yes` | Install without asking |

Also takes `--json`, `--data-dir` ([shared options](#shared-options)).

### `aa tui`

Open the interactive app: chat with the evidence, choose models, run every command.

```text
aa tui [options]
```

Running `aa` alone in a terminal does the same. See [The terminal app](tui.md).

| Option | What it does |
|---|---|
| `--engagement <id>` | Engagement id: unlock it first, instead of the picker |

Also takes `--data-dir` ([shared options](#shared-options)).
