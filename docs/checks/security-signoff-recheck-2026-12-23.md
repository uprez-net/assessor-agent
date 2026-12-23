# Issue #225 item 5: the Dec 17 security sign-off, rechecked against today's code

Rechecked on 23 December 2026 against `staging` at 8676110 (v0.6.0). The sign-off evidence in
`docs/security-signoff.md` was gathered on 17 December at 483e528.

This is a recheck of the evidence, not the sign-off. The ticks in `docs/security-signoff.md` are
a person's, and so are the security-gate reviews.

## Short answer

The evidence still holds: every suite it names passes today. But three things moved after
Dec 17, and the sign-off should cover them before anyone ticks it:

1. The desktop app (threat model 5.12) is new, and no statement in section 1 covers it.
2. Statement 8 says the idle lock covers only the review screen. It now also covers `aa tui`
   and the desktop app.
3. The Vercel AI Gateway provider, added in v0.5.0, is pinned in the code but missing from
   threat model 5.6 and statement 6.

## Test results

The suites the sign-off names, run together today:

| | 17 December (483e528) | 23 December (8676110) |
|---|---|---|
| Tests | 990 across 56 files | 1,649 across 129 files |
| Pass | 978 | 1,636 |
| Fail | 0 | 0 |
| Skipped | 12 | 13 |

Today's run covered `packages/store/test`, `packages/crypto`, `packages/sandbox/test`,
`packages/parse/test`, `packages/audit/test`, `packages/eval/test/matrix/egress.test.ts`,
`packages/llm/test` and `packages/export/test`, plus the CLI tests `canary-scan`,
`unlock-refusals`, `single-instance`, `idle`, `review`, `redaction`, `crash-report`,
`doctor-host` and `seal`. The run is wider than Dec 17's, so the counts are not like for like.

The 13 skips are tests that need something this Linux container lacks (a real host check, OS
process limits, a llama-server binary, a signed zip). They are in the store layout-database and
host-check tests, the sandbox process-group, containment, os-limits and runner tests, the llm
llama-server contract test, the export verify test and the CLI doctor-host test. Those are the
same kinds of skip as on Dec 17; they still need a run on real Windows and macOS.

## Evidence paths

Every file the sign-off cites exists, with one wording slip: statement 1 cites
`security-notes.md`, which is `docs/security-notes.md`.

## What changed since Dec 17

Commits since 483e528 that touch the evidence:

| Path | Commits |
|---|---|
| `docs/threat-model.md` | 20 |
| `packages/llm/test` | 16 |
| `packages/parse/test` | 9 |
| `packages/sandbox/test` | 4 |
| `packages/store/test/canary.test.ts` | 2 |
| CLI `review.test` | 3 |
| CLI `doctor-host` | 2 |
| `SECURITY.md`, rollback, rows, instance-lock, single-instance, crash-report | 1 each |
| `exports.ts`, `seal.ts`, `budget.ts`, `zip/verify.ts`, `keychain.ts`, `destroy.ts`, `idle.ts` | 0 |

The security-gate source (crypto, store, audit, sandbox, parse, llm and guards) has 37 commits
since Dec 17, mostly in llm, parse and sandbox.

## Findings, by sign-off section

### Section 1: threat model statements

- **Statement 8 is out of date.** It says the idle lock covers only the review screen. Threat
  model 5.11 now says `aa tui` sits behind the same idle lock, and 5.12 says the desktop app
  clears its data on the idle lock. The statement should say so, or the sign-off signs a
  narrower claim than the product makes.
- **The desktop app has no statement.** Threat model 5.12 (the Tauri shell, decision 0010) is
  new since Dec 17. Section 7 of the threat model still lists eight statements, none about the
  desktop app. Either add a ninth, or note in the sign-off that the desktop app is out of its
  scope.
- **Statement 6 and threat model 5.6 miss a provider.** 5.6 names OpenAI, Anthropic, Gemini and
  OpenRouter as the pinned providers. `packages/llm/src/provider-registry.ts` also pins
  `vercel-gateway` (key variable `AI_GATEWAY_API_KEY`), added in v0.5.0. The code pins it; the
  document should list it.
- **The network-share refusal is still not built.** Nothing in the code refuses an engagement
  folder on a network share. That matches what the threat model already says is open, but it is
  worth repeating to whoever signs.
- **The v0.5.0 parse pool still parses in the sandbox.** `apps/cli/src/commands/ingest.ts` uses
  `sandboxParser`, so the faster parse pool did not move parsing out of the sandbox. The
  parse-in-sandbox claim still holds.
- **Path slip:** statement 1's `security-notes.md` is `docs/security-notes.md`.

### Section 2: P6-T4 sign-off

The export and seal code it rests on (`exports.ts`, `seal.ts`, `zip/verify.ts`) has no commits
since Dec 17, and its tests pass. Nothing to change.

### Section 3: the exports/ format and `aa seal` decrypted

Unchanged since Dec 17, tests pass. v0.6.0 adds the annex-shaped second sheet to the controls
matrix, which is still written into `exports/` and sealed the same way; the export tests cover
it.

### Section 4: the 100 KiB ratio grace

`budget.ts` is unchanged and its tests pass.

### Section 5: security-gate reviews

The gate code has moved (37 commits, above) and there is still no recorded human review of it.
The reviews named in section 5 (#15, 16, 17, 18, 19, 22, 23, 24, 28, 47 and 48) would need to
look at today's code, especially llm, parse and sandbox.

## Suggested next steps

1. Update threat model statement 8 and 5.6, and decide whether the desktop app gets a ninth
   statement.
2. Fix the path in statement 1.
3. Rerun the evidence suites on real Windows and macOS to clear the 13 skips.
4. A person does the section 5 reviews against today's code and ticks the sign-off.
