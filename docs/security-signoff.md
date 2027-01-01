# Security owner sign-off list

2026-12-17 · gathered for the security owner (@nabeel-w, `.github/CODEOWNERS`)

Every sign-off, review or decision that the build left to the security owner, in one place, with
the evidence to check before ticking it. **Nothing here is signed off.** Each box is the security
owner's own to tick, in this file or on the issue it names. Ticking one means "I read the
evidence and accept the statement", not "the code is certified".

Test evidence below is from `staging` at `483e528` (17 December 2026): the hostile-file, egress,
canary, audit tamper, unlock refusal, crash report, export and seal suites, 990 tests across 56
files, ran locally with 978 passing, 12 skipped and none failing. The skips are the live
llama-server contract tests (CI's `contract (llama-server)` job runs those against a real server)
and cases that run only on POSIX or with `SLOW` set. CI's `verify`, `build` and platform smoke
jobs run the full suite on every pull request.

## 1. Threat model statements (`docs/threat-model.md`, section 7; #57)

These are the statements section 7 asks someone to accept before the threat model is relied on.

- [ ] **1. Out of scope (section 4).** Malware running as the assessor while an engagement is
  unlocked, a compromised OS or hardware, a compromised model server, clear copies the assessor
  makes, and side channels. Evidence: section 4; the same limits are stated to users in
  `SECURITY.md` and `security-notes.md`.
- [ ] **2. Accepted leakage of the store (section 5.2).** What a person with a copy of the folder
  learns without a key (sizes, counts, timing and the other items listed there). Evidence:
  section 5.2; canary scans of the db, `-wal`, `-shm` and evidence files
  (`packages/store/test/canary.test.ts`, `apps/cli/test/canary-scan.ts`) pass.
- [ ] **3. Keychain-only unlock (section 5.1).** On a machine with a keychain, anyone who can act
  as the logged-in user can unlock the engagement with no passphrase; the OS login and screen lock
  are what protect it. Evidence: section 5.1; `packages/crypto/src/keychain.ts`;
  unlock refusals in `apps/cli/test/unlock-refusals.test.ts` pass.
- [ ] **4. No OS-level sandbox for the parse child (section 5.4).** The child is the same binary
  running as the same user, with a bare environment, parent-enforced limits, process-group kills
  (a Job Object on Windows), an OS memory limit and its network APIs replaced. A parser exploit
  could still read the user's files or reach the network through the APIs section 5.4 lists. The
  OS memory limit is not set on macOS, where the watchdog stays the limit. The Windows Job
  Object uses `bun:ffi` in one file, an exception to the no-native-code rule (#85, decision
  0007). Evidence: section 5.4; `packages/sandbox/test` (run on Linux, macOS and Windows) and
  the zip bomb and budget tests in `packages/parse/test` pass.
- [ ] **5. The network-share refusal, and the limits of three Phase 9 protections.** The
  network-share refusal is still not implemented and was not made a v0.1.0 blocker. The
  single-writer lock (#103), the outside rollback anchor (#100) and row-level replay detection
  (#102) are in, with the limits decision 0006 records: the rollback anchor works only when the
  assessor keeps the `record` line outside the data folder, and rows are checked against the last
  clean lock only. Evidence: sections 5.2, 5.3 and 5.11; `packages/audit/test/rollback.test.ts`,
  `packages/audit/test/rows.test.ts`, `packages/store/test/instance-lock.test.ts` and
  `apps/cli/test/single-instance.test.ts` pass.
- [ ] **6. Hosted providers on NC engagements (section 5.6).** Off unless `--allow-hosted`;
  refused with exit code 2 for OS, P, S and TS; keys only from the keychain or a named environment
  variable. Evidence: section 5.6; `packages/eval/test/matrix/egress.test.ts` and `packages/llm/test`
  pass.
- [ ] **7. Crypto-shredding limits (section 5.10).** `aa destroy` cannot reach older copies of
  `engagement.toml` (backups, snapshots, sync tools, SSD blocks); with the passphrase or recovery
  code such a copy still opens surviving data. `aa destroy` tells the user so. Evidence:
  section 5.10; `apps/cli/src/engagement/destroy.ts`.
- [ ] **8. The hardening pass (P6-T4, #56).** The idle lock covers the review screen and, since they
  were added, the terminal app and the desktop app; the redaction review in section 5.9 found no change
  needed; `aa doctor` reports wide permissions and narrows them only with `--fix-permissions`. Evidence: sections 5.9 and 5.11; `apps/cli/test/idle.test.ts`,
  `review.test.ts`, `redaction.test.ts`, `crash-report.test.ts` and `doctor-host.test.ts` pass.
- [ ] **Threat model reviewed (#57, P6-T5 "Reviewed by the security owner").** Tick when the
  eight statements above are decided. Then the "Status" paragraph at the top of the threat model
  can be updated to say so.

## 2. Hardening pass sign-off (#56, P6-T4)

- [ ] **Security owner sign-off on P6-T4.** Merged in #165. What changed: idle lock on the review
  screen (`apps/cli/src/engagement/idle.ts`), full `aa doctor` checks (keychain, endpoint TLS,
  SQLite features, disk permissions), crash handler, redaction review. Evidence: threat model
  sections 5.9 and 5.11, the tests listed under statement 8, and the suite run above. The other
  P6-T4 check, "all hostile and egress suites green", is a fact and is recorded on #56.

## 3. The encrypted exports and the sealed pack (#161, section 2)

- [ ] **The `exports/` store format** (`packages/store/src/exports.ts`). Each export is written as
  `exports/<blob-id>.enc` under a key from `deriveFileKey` (HKDF of DK with `file/<blob-id>`), with
  the export's name sealed inside alongside its content, so the folder shows only how many exports
  there are. Writing one removes the earlier copies of that name; a file aa did not write is
  refused as tampering. Note for the decision: blob ids are UUIDv7, so a file name also shows when
  each export was written, which is in line with the timing leakage accepted in section 5.2.
  Evidence: `packages/store/test` and `packages/export/test` pass.
- [ ] **`aa seal` puts the stored exports into the pack decrypted**, as `exports/<name>`
  (`packages/export/src/seal.ts`). Before #158 it copied the encrypted bytes. The pack already
  holds the decrypted audit trail and is in clear, like any `--out` folder; its signed
  `manifest.json` lets `aa seal verify` find a changed, missing, renamed or added file offline.
  Evidence: threat model section 5.11; `packages/export/test` and `apps/cli/test/seal.test.ts` pass.

## 4. The ratio grace in the parser limits (BUILD-SPEC, P2-T4 note)

- [ ] **One 100 KiB grace per parsed file** on top of the 100:1 compression ratio, drawn from a
  single pool so a file can never expand past 100 × its size + 100 KiB. The spec's note on P2-T4
  marks it "for the security owner to sign off". Evidence: `docs/BUILD-SPEC.md` (the note under
  P2-T4), `packages/parse/src/tree/budget.ts`, `packages/parse/src/zip/verify.ts`, and
  `packages/parse/test/budget.test.ts` and `zip-bomb.test.ts`, which pass.

## 5. Security-gate reviews

The review gate for `crypto`, `store` codecs, `audit`, `sandbox`, `parse` limits, the `llm`
allow-list and `guards` is "two humans, one of them the security owner" (BUILD-SPEC, "Review
gates"). The task issues for that work still show "Independent review passed before merge"
unticked: #15, #16, #17, #18, #19, #22, #23, #24, #28, #47, #48. Agent reviews ran on these pull
requests under the v0.1.0 review policy (build, CI green, enough tests), but no human review is
recorded.

- [ ] **Decide how to record these gates for v0.1.0:** review the security-gate code now, accept
  the agent reviews for v0.1.0 and make human review a gate for v0.2.0, or something else.
