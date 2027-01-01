# Getting help during the pilot

This guide ships in the offline bundle as `SUPPORT.md`. It explains how to report a problem with
Assessor Agent (`aa`) without ever sharing client data, and what a crash report holds.

`aa` never sends anything on its own: no telemetry, no crash upload (PRD SR-2), and no update
check unless you ask for one or turn on the check at start.
When something goes wrong, `aa` writes what the maintainers need to a file or to your terminal,
and you decide whether to pass it on. Both things you may pass on, the `aa support` report and a
crash report, are redacted by design: they are built only from versions, the platform, check
results and fixed error names, never by copying text from your engagement.

## Reporting a problem

1. Run, on the machine where the problem happened:

   ```sh
   aa support --out aa-support.md
   ```

   This runs the offline doctor checks and collects any saved crash reports. It needs no network
   and does not unlock an engagement. Without `--out` it prints the report; with `--json` it
   prints or saves the same report as JSON. Add `--data-dir <path>` if you use one.
2. Read the whole file. It is short, and you should be able to account for every line.
3. Fill in "What happened", "What you expected" and "How to reproduce" in your own words. Do not
   add evidence text, file or folder names from an engagement, client or system names, prompts,
   model replies, screenshots of the review screen, keys or passphrases. Describe the shape of
   the problem instead ("a 40-page PDF with scanned pages", "an XLSX with 12 sheets").
4. On a connected machine, open a new issue at
   `https://github.com/uprez-net/assessor-agent/issues/new/choose`, choose **Pilot issue**, and
   paste the file. If `aa` runs on an offline machine, move the file the way your firm moves any
   other file off that machine; it holds no client data, but your firm's media rules still apply.

Issues in the repository are public. A security problem (anything that could expose client data
or get around a safeguard) goes through private reporting instead: see `SECURITY.md` in the
repository.

## What `aa support` includes

This is the complete list. The report's schema (`SupportReport` in `packages/core`) refuses
anything else.

| Field | Example | Where it comes from |
|---|---|---|
| `aa` version | `0.9.1` | the binary |
| Platform and architecture | `linux x64 (glibc)` | the operating system; only the six supported values |
| Bun version | `1.4.4` | the runtime inside the binary |
| Doctor checks | `sandbox: ok` | `aa doctor --offline`, name and status only |
| Crash report counts | `2 saved, 0 unreadable` | the crash reports folder |
| Up to five crash reports | see below | the crash reports folder, newest first |

The doctor's detail text and the data root's path are left out, because they can name your
folders. Fields that `aa` cannot recognise are shown as `unknown`, never guessed.

## Crash reports

When `aa` hits an error it did not expect, it stops with exit code 3 and prints:

```text
aa: internal error (TypeError, ENOENT)
aa: a crash report with no client data was saved to <data root>/crash-reports/crash-<day>-<n>.json
aa: nothing was sent anywhere; run `aa support` to prepare an issue report (SUPPORT.md)
```

The report is a small JSON file in the `crash-reports` folder of the data root (the one
`aa doctor` shows, or `--data-dir`), readable only by you (mode 0600 in a 0700 folder on Linux
and macOS; on Windows, your profile's permissions). It holds exactly these fields
(`CrashReport` in `packages/core`):

| Field | Example | Notes |
|---|---|---|
| `format` | `2` | the report's format version |
| `at` | `2026-12-16` | the day it crashed (UTC); never the time |
| `version`, `platform`, `arch`, `bun` | `0.9.1`, `linux`, `x64`, `1.4.4` | left out when not one of the known values |
| `command` | `init` | the `aa` command that ran, only if it is one of `aa`'s own commands; never an argument or option value |
| `error.name` | `TypeError` | a built-in error class, or `[redacted]` for any other name |
| `error.code` | `ENOENT` | one of `aa`'s own error codes or a short list of operating-system codes; left out otherwise |
| `frames` | `packages/store/src/open.ts:88:12` | up to 24 stack locations: file, line and column only |

A stack location is kept only if its file is one of `aa`'s own source files or a bundled
library's, as the release binary's source map names them (`apps/`, `packages/` or `tools/` under
`<name>/src/`, or `node_modules/`) ending in `.ts`, `.tsx`, `.js`, `.mjs` or `.cjs`. Function
names are dropped. A path on your machine never
matches, so a run from source keeps no locations at all. The maintainers read the locations
against the `aa.map` file that ships with each binary.

**What is never in a crash report or an `aa support` report**: the error's message, its stack text,
its cause, any other property of the error, command-line arguments other than the command name,
environment variables, paths, file names, evidence text, prompts, model replies, engagement
names or ids, keys, passphrases and API keys. These are left out by construction, not filtered
out: the report is assembled field by field from the closed sets above, so there is no field in
which such text could travel.

When `aa` reads crash reports for `aa support`, it checks each file against the same strict
schema. A file that was edited to hold anything else, or that is not a crash report at all, is
counted as unreadable and never shown. So are reports of format 1 (before v0.2.0), which kept
the exact time of the crash.

The report is named after the day it crashed and its number that day (`crash-2026-12-16-1.json`),
and its file times are set to that day, so neither says when in the day `aa` ran. At most 20
reports are kept: saving another removes the oldest.

If the report cannot be saved (a read-only disk, for example), `aa` prints one line saying so
after the error's name and code; the report itself is not printed. The parse sandbox's child process writes no files, so it saves no crash
report; a crash there shows up as a failed file in the command that started it.

Crash reports are not engagement data and are not encrypted or removed by `aa destroy`. Delete
the `crash-reports` folder whenever you like; `aa` recreates it when it next needs it.

## Checking a report yourself

Before you share a report, search it for anything that would identify your client, for example:

```sh
grep -i -e "<client name>" -e "<system name>" -e "<a folder name>" aa-support.md
```

No match is expected. If you ever find client data in a crash report or an `aa support` report,
do not share the report; report it privately as a security problem (`SECURITY.md`), describing
only which field held it.

## For maintainers and reviewers

- Schemas: `CrashFrame`, `CrashReport` and `SupportReport` in `packages/core/src/schemas/support.ts`;
  error names and codes reuse the log redaction allow-list (`reduceError` in
  `packages/core/src/log-fields.ts`).
- Building and saving: `apps/cli/src/support/` (`crash-report.ts`, `crash-store.ts`,
  `crash-handler.ts`, `issue-report.ts`); `apps/cli/src/main.ts` routes uncaught exceptions,
  unhandled rejections and errors from any command to the crash handler, in place of Bun's
  default, which prints the message and stack.
- Tests: `packages/core/test/support-schemas.test.ts`, `apps/cli/test/crash-report.test.ts`
  (property test: a canary planted in the message, cause, path, name, code, stack and arguments
  never reaches the report) and `apps/cli/test/crash-support.test.ts` (an uncaught throw and an
  unhandled rejection in a real process print no canary and leave none on disk; edited crash
  files are never shown; `aa support` end to end).
- Nothing here uses the network; `bun run check:network` enforces that outside `packages/llm`.
