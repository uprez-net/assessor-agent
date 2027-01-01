# Mapping, gaps and review

This is the middle of an assessment: from a pile of evidence to an outcome you have decided for each
control. The model suggests, fixed rules check, and you decide.

## Which controls are in scope

An engagement is pinned to one ISM release, and its classification sets the baseline. For example, the
December 2026 release has 1,053 controls for a non-classified system and 1,064 for a PROTECTED one. A newer
release never changes an engagement you have started.

![Controls in scope](images/analysis-controls.webp)

- `aa controls list --class P` lists a baseline.
- `aa controls diff --from <older release>` shows what changed between two releases.
- `aa controls scope set ISM-1507 out --engagement <id> --reason "..."` takes a control out of scope, with
  your reason. In the apps it is under **Analysis**, or `/scope-set`.

## Map: a proposal for each control

Map reads the evidence for each control and proposes an outcome, how good the evidence is and why, with the
words it rests on.

![Map, before a run](images/analysis-map-form.webp)

Start with a few controls to see how your model does. Leave **Controls** empty for every control in scope,
which can take hours on a small machine. You can read, ask and review while it runs, and stop it at any time.

![Map, after a run](images/analysis-map-result.webp)

On the command line:

```sh
aa map --engagement <id> --control ISM-0580 --control ISM-0974
aa map --engagement <id> --parallel 4          # every control in scope
```

### What is checked before you see a proposal

Each proposal has to pass these checks, which use no model:

| Check | What it refuses |
|---|---|
| The source exists | A quote from a passage that is not in the evidence |
| The quote matches | Words that are not in the source, word for word |
| The outcome is a real one | Anything but the seven outcomes below |
| The evidence rating is fair | A rating above what that kind of evidence can show. A policy on its own caps at Poor, a scan at Fair |
| "Effective" has evidence | An "Effective" with no checked quote |
| No planted instructions | A proposal that rests on text written to steer an AI |

A proposal that fails gets one more try. If it still fails, the control is marked **needs assessor** and you
decide it yourself.

## Gaps: what is missing or doesn't add up

Gaps runs fixed rules over the evidence, then drafts a request to the client for each gap. With a model it
also proposes outcomes for the controls those requests touch. Turn on **Rules only, with no model** to skip
that.

![What the gap rules found](images/analysis-gaps-result.webp)

| Rule | What it gives you |
|---|---|
| Evidence register (FR-40) | Every file with its title, id, version, date and status. Finds duplicates and drafts |
| Document set and currency (FR-41) | Expected documents that are missing, and reviews or certificates past their date |
| Client control matrix (FR-42) | The client's own control spreadsheet, read into one shape whatever its columns |
| Control coverage (FR-43) | Controls the client's annex leaves out, and ones that are unknown, rescinded, not applicable or at another revision |
| Cross-references (FR-44) | Every "see document X, section Y", followed. Finds references that lead nowhere or don't say what is claimed |
| RFI log and gap requests (FR-45) | The numbered request log, the chase list, and requests drafted from the gaps, most useful first |
| Interview packs (FR-46) | Your open questions, grouped by who to ask, with what they should bring |
| Justification wording (FR-47) | Justifications in your firm's house style |
| Matrix checks (FR-48) | Missing justifications, "Effective" on Poor evidence, copied wording and bad control ids |
| Documents reviewed, redaction check (FR-49) | The report's appendix, and secrets or personal details to redact |

On the command line, `aa gaps --engagement <id> --rules-only`. Add `--out gaps.xlsx` or `--out gaps.md` to
write the result to a file, in clear.

### Rule settings

Some rules need to know something only you can tell them. Without it they are skipped, and say so. Set them
under **Settings**, **Change rule settings**, or with `aa rules set`:

| Setting | Gives the rules | Looks like |
|---|---|---|
| `--assessment-date` | The day to judge dates against | `2026-11-30` |
| `--expected-documents` | The documents the client should supply | `[{ "documentId": "POL-006", "title": "Logging policy" }]` |
| `--scope` | The controls in scope | `["ISM-0580", "ISM-0974"]` |
| `--column-mappings` | Which column is which in the client's spreadsheet | `[{ "path": "annex.xlsx", "columns": { "controlId": "Ref" } }]` |
| `--lint-rules` | Your firm's own matrix checks | `{ "severities": {}, "checks": [] }` |
| `--house-style` | Your firm's justification templates | `{ "templates": { "Not applicable": "{control} does not apply because {reason}." } }` |
| `--interviews` | The questions to ask | `[{ "role": "System owner", "question": "...", "ismIds": [], "bring": [] }]` |
| `--justifications` | The controls to word, and the values to use | `[{ "ismId": "ISM-0580", "outcome": "Not applicable", "values": { "reason": "..." } }]` |

All but the date are JSON files. `aa rules show` prints what is set, and `--unset <name>` removes one.

## Review: you decide

**Review** lists every control with a proposal or a decision. The evidence is beside it, with the quoted
words highlighted.

![Reviewing a control](images/review-proposal.webp)

| You choose | What happens |
|---|---|
| **Accept** | The proposed outcome becomes yours |
| **Edit** | You set the outcome and write the justification |
| **Reject** | You turn the proposal down, set the outcome and write why |
| **Details** | You record how the control is implemented, who is responsible, how you assessed it and what is left to fix |

![Setting your own outcome](images/review-edit.webp)

Your name, the time and your reason are recorded with each decision. Map can propose again after that, but it
can't change what you decided: the control is marked as having a new suggestion and waits for you.

![Recording a control's details](images/review-details.webp)

### The outcomes

The seven are the ones in the IRAP Common Assessment Framework.

| Outcome | In short |
|---|---|
| Effective | The evidence shows the control is in place and doing its job |
| Ineffective | The control is there, but it does not do its job |
| Alternate control | Something else meets the same need |
| Not assessed | It was not looked at |
| Not applicable | It does not apply to this system |
| No visibility | There was not enough to see whether it is in place |
| Not implemented | It is not there |

Use the framework's own definitions when you decide. This table is only a reminder.

### Filters

Filter by **status** (all, undecided, needs assessor, new suggestion, decided) and by **outcome** to work
through a queue a piece at a time. Keys are in [the terminal app's guide](tui.md#reviewing-proposals) and work
in the desktop app too.

## Requests for information

A request is a question to the client about a control. Write your own, or raise all those Gaps drafted.

![Raising a request](images/rfi-raise.webp)

Each gets a number that never changes, from RFI-001. `aa` sends nothing: copy the text to the client, then
record their answer and close it. The log shows how long each has been open, and which are overdue.

![The request log](images/rfi-log.webp)

```sh
aa rfi add --engagement <id> --from-gaps
aa rfi add --engagement <id> --question "Please supply the 2026 restore test." --control ISM-1515 --due 2027-01-20
aa rfi answer RFI-003 --engagement <id> --answer "Supplied on 12 January."
aa rfi close RFI-003 --engagement <id>
aa rfi list --engagement <id> --out chase-list.xlsx
```

## Memory

Memory holds what you have told the engagement: notes, house-style rules and answers to requests. Your review
decisions go in by themselves. Later proposals read it, so a correction on one control helps with the next. It
never leaves its engagement.

![Adding a note](images/memory-add.webp)

```sh
aa memory add --engagement <id> --kind style --text "Write justifications in the third person."
aa memory search --engagement <id> "logging exception"
```
