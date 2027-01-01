# Exports, seals and the audit log

Everything `aa` holds is encrypted. This page covers the three things you can take out of it, and how you or
anyone else can check them later.

> [!WARNING]
> **Anything you write out is not encrypted.** Exports, sealed packs and audit trails are ordinary files in
> the folder you name. Keep and send them as their classification requires.

## Export the matrix and the report

Go to **Outputs**, **Export**, or run `aa export`.

![Exporting](images/outputs-export-form.webp)

| File | What it is |
|---|---|
| `controls-matrix.xlsx` | One row for each decided control: its text, how it is implemented, who is responsible, the outcome, the evidence and your justification. A second sheet has the same rows in the columns of ASD's System Security Plan Annex template |
| `controls-matrix.csv` | The matrix alone, for other tools |
| `report-draft.docx` | The report draft in the layout of ASD's IRAP Assessment Report template |
| `report-draft.md` | The same draft in Markdown |

![What an export wrote](images/outputs-export-result.webp)

- **Only your decisions go in.** A control you have not decided is not exported. By default the export stops
  and says how many are left. Turn on **Export the decided controls though some are undecided** (`--partial`)
  to go ahead without them.
- **Assessment degree** is Basic, Focused or Comprehensive, and is stated in the report.
- **A check for secrets and personal details** runs over your wording first, and names any control to look at.
- **Every page carries the classification.**

The copy inside the engagement stays encrypted. Files in clear are written only when you name a folder, which
must be new.

```sh
aa export --engagement <id> --degree Focused --out ./report
aa export --engagement <id> --partial            # keep it encrypted in the engagement only
```

[ASD templates](asd-templates.md) says how the layouts compare with ASD's own documents. The report is a draft:
read it and finish it yourself.

## Seal the engagement

A sealed pack is a folder that proves what you assessed and what you decided, as it stood that day. Go to
**Outputs**, **Seal**, or run `aa seal create`. Export first, so there is something to put in it.

![Sealing](images/outputs-seal.webp)

| In the pack | What it is |
|---|---|
| `manifest.json` | The signed list: the hash of every piece of evidence, the state of the audit log and every file below |
| `audit/entries.jsonl` | The whole audit trail |
| `exports/` | The newest of each export |

The evidence itself is not in the pack, only its hashes. The pack is signed, not encrypted.

```sh
aa seal create --engagement <id> --out ./sealed-pack
```

## Check a pack

Anyone with `aa` can check a pack, offline and without the engagement: **Outputs**, **Check a pack**, or
`aa seal verify`.

![A pack that checks out](images/outputs-check.webp)

| Result | Means | Exit code |
|---|---|---|
| `intact` | Every file matches, and the signature is from the key you trust | 0 |
| `consistent, but NOT verified` | Every file matches, but there was no trusted key to say who signed it | 1 |
| `TAMPERED` | A file was changed, added or removed, or the signature is wrong | 2 |

"Consistent" is what your client will see, because their computer has never met your key. Send them the audit
public key by another route, such as reading it out on a call. They then run:

```sh
aa seal verify ./sealed-pack --public-key <key>
```

`aa init` prints that key when you create the engagement. Record it somewhere other than your computer.

## The audit log

Every action is recorded: who did what and when, every model call and every refusal. The entries are chained
together and signed, so a changed, removed or reordered entry shows.

```sh
aa audit verify --engagement <id>
```

It works offline and without unlocking the engagement. In the desktop app it is under **Outputs**. The results
are the same three as for a pack.

### Catching an old copy put back

If someone replaced your whole data folder with an older copy of itself, everything in it would still agree.
To catch that, `aa audit verify` prints a `record` line. Keep it somewhere outside the data folder, then give
it to a later check:

```sh
aa audit verify --engagement <id> --expect-head <entries>:<hash>
```

A log that doesn't reach that point is reported as tampered.

### Reading it

`aa audit export --engagement <id> --out trail.jsonl` writes the whole trail, decrypted, one entry to a line.
It names files and controls, so treat it like the evidence.
