# 0012: ISM December 2026, ASD's SSP annex template and the assessment degree

- **Status:** accepted (product owner, 23 December 2026)
- **Decided by:** Nabeel (product owner and assessor adviser)
- **Tracking:** #225, items 1 to 5 (the adviser's and the security owner's checks); follows #161

## Context

ASD published the December 2026 ISM on 18 December 2026, with a new System Security Plan Annex
Template (`System_security_plan_annex_template_December_2026.xlsx`). The template is the shape an
entity hands its SSP annex over in, and the shape an assessor fills in. Reading it against
`docs/asd-templates.md` raised four questions in #225:

- `aa` bundled only release 2026.09.4.
- The annex's **Implementation Status** column ("Implemented", "Not Implemented" and so on) was
  read as the control's outcome, though it only says whether the control is in place. The
  assessor's finding is in **Assessment Outcome** ("Fully Effective", "Not Effective" and so on).
  Its **Assessment Comments** column was not read at all. Matrix lint then reported every row of a
  correctly filled annex as an inconsistent term, and every principle row (GOV-01 to REC-04) as a
  malformed control id.
- Our controls matrix had no sheet an assessor could paste into ASD's template.
- The assessment degree (Basic, Focused, Comprehensive) was deferred on 19 December 2026 until the
  Cloud Controls Matrix could be read. The new annex template has no degree column.

The Cloud Controls Matrix itself is still not read: cyber.gov.au refused the build environment's
browser on 23 December 2026, as it refused its network on 17 December.

## Decision

### The December 2026 release is bundled beside September

- `packages/assets/src/ism/2026.12.18/` holds ASD's OSCAL release v2026.12.18 (commit
  `f4fc2a9`), byte for byte, pinned by SHA-256 in its `snapshot.json`. It has 1,179 controls (NC
  1,053, OS 1,064, P 1,064, S 1,128, TS 1,137), 66 more and about 30 fewer than September.
- The newest release is the default for a new engagement, so new engagements get December.
  Engagements pinned to 2026.09.4 keep it, and `aa controls diff` compares the two.
- December's OSCAL no longer marks Essential Eight maturity levels, so `essentialEight` is empty
  for every control of that release. Nothing in `aa` depends on it beyond listing.
- A control now carries its guideline's **section** (`Control.section`), the group between the
  guideline and the topic, which the annex template lists in its own column.

### An annex in ASD's template is read by its outcome

- The column mapping prefers a header named Assessment Outcome (or Outcome, Effectiveness) for the
  status, over Implementation Status. Assessment Comments maps to the justification.
- Matrix lint accepts the annex's own outcome words as written, and reads them as the framework's
  for its checks: Fully Effective as Effective (so "Fully Effective on Poor evidence" is still an
  error), Not Effective as Ineffective, Insufficient Evidence as No visibility, Not Assessed and
  Not Applicable as themselves. Partially Effective has no equivalent, so a firm's checks limited
  to some outcomes skip it.
- A principle row (GOV, IDE, PRO, DET, RES or REC and two digits) is not a malformed control id.

### The controls matrix XLSX has a second sheet in the annex's columns

`controls-matrix.xlsx` gets a sheet "System security plan annex" after "Controls matrix", with
the same decided rows in the template's columns and words. The CSV stays the matrix alone. Our
terms map to the template's lists (`packages/core/src/schemas/ssp-annex.ts`):

| Ours | Assessment Outcome | Implementation Status |
|---|---|---|
| Effective | Fully Effective | Implemented |
| Ineffective | Not Effective | Implemented |
| Alternate control | Fully Effective | Alternative Measures |
| Not implemented | Not Effective | Not Implemented |
| No visibility | Insufficient Evidence | Not Determined |
| Not assessed | Not Assessed | Not Determined |
| Not applicable | Not Applicable | Not Applicable |

| Our responsibility | Responsibility | Implementation Source |
|---|---|---|
| Organisation | System Owner | Self-Implemented |
| Provider | External Service Provider | Inherited |
| Shared | Shared | Hybrid |
| none recorded | Not Determined | Not Determined |

A Not applicable outcome is Not Applicable in both. Assessment Comments holds the justification,
then "Outcome: Alternate control" or "Outcome: Not implemented" where the template's word stands
for two of ours, then the provider's name. Partially Effective is never written: the framework
has no such outcome. The sheet is marked with the label above and below, like the matrix.

### One assessment degree per assessment, in the report

- The degree is one choice for the whole assessment, not a column per control: ASD's annex
  template has none, and the Common Assessment Framework describes it for the assessment.
- `aa export --degree <Basic|Focused|Comprehensive>` (and the TUI's export form) states it in
  the report draft's new section "6.1 Assessment methodology". Without it, that section asks the
  assessor. It is recorded in the `export.stored` audit entry and the export's `--json`.

## Not decided here

- The Cloud Controls Matrix's own columns: still to read from cyber.gov.au by someone it lets in.
- The CC BY 4.0 question for ASD's templates: the annex template is not committed; only its
  column names and lists are, as facts the code must match.
- The human checks of #225 items 1 to 3 and 5 (terminals, keychains, Word, the security
  sign-off) stay with the people named there.
