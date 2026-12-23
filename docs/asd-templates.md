# ASD templates for the exports

2026-12-17 · Spec Appendix F ("Get the current ASD IRAP report and controls-matrix templates for
the export layout"), P6-T1 (#53), P6-T2 (#54), follow-up #161

This note records which ASD documents set the layout of the two things `aa export` writes, the
controls matrix (`controls-matrix.xlsx` and `.csv`, `packages/export/src/matrix.ts`) and the report
draft (`report-draft.docx` and `.md`, `packages/export/src/report.ts`), and where our layout
differs from them. Since #172 and #173 (19 December 2026) both follow the layouts below. It is
a reference only: the ASD files themselves are not in this repository (see "Licence"). The
column review it prepares is still the assessor adviser's (#161); nothing here is that review or
its sign-off.

## The documents

| Document | Version and date | Where | What it gives us |
|---|---|---|---|
| IRAP Assessment Report Template (Word) | "ASD Report template version V1.0 - 2025"; template history 0.1 (July 2022), 1.0 (February 2025) | <https://www.cyber.gov.au/sites/default/files/2025-02/IRAP-Assessment-Report-Template-V1.0_2025.docx> | The report's sections and its tables. Attachment A is the controls matrix, which the template points to but does not contain. |
| IRAP Common Assessment Framework (PDF) | v1.0, April 2025; replaces the IRAP Assessment Process Guide (July 2022) | <https://www.cyber.gov.au/sites/default/files/2025-04/IRAP%20common%20assessment%20framework.pdf> | What the controls matrix must hold, the outcome terms, evidence quality, assessment methods and degrees. Requirement IRAP-AR-0045 has assessors use ASD's report template. |
| Cloud Security Assessment Report Template (Word) | V1.0, 6 July 2022 | <https://www.cyber.gov.au/sites/default/files/2023-03/Cloud-Security-Assessment-Report-Template-06-July-2022.docx> | The older cloud template. The 2025 template above has taken in its system and control-overview tables; kept here only to explain older reports. |
| System Security Plan Annex Template (Excel) | December 2026, published with the ISM on 18 December 2026 | The ISM page on cyber.gov.au; copy provided by the product owner | The annex's columns and its lists of Responsibility, Implementation Status, Implementation Source and Assessment Outcome. `aa` reads an annex in this shape and writes a second matrix sheet in it ([decision 0012](decisions/0012-ism-december-2026-and-ssp-annex.md)). |
| Cloud Controls Matrix (CCM, Excel); file named "Cloud security controls matrix template" | December 2026 | The ISM page on cyber.gov.au; copy provided by the product owner (23 December 2026) | What a cloud assessment's matrix holds per control, and its Implementation Status list. `aa` reads a matrix in this shape (below, "ASD's Cloud Controls Matrix"). The Cloud Assessment and Authorisation guide (January 2024) describes its purpose but lists no columns. |

Retrieved on 17 December 2026. The two Word templates and the framework PDF were read through a
fetched copy, because direct downloads from cyber.gov.au were refused from the build
environment. Before relying on a version above, check it on cyber.gov.au: ASD replaced the July
2022 templates without changing the old links.

## Licence

The answer is not clear enough to redistribute the files, so only this reference is committed.

- The framework PDF says that, apart from the Coat of Arms and where otherwise stated, its
  material is under Creative Commons Attribution 4.0 International, and that this applies only to
  the material in that document.
- The 2022 cloud template carries the same CC BY 4.0 statement.
- The 2025 report template, as read, carries no licence statement of its own.
- cyber.gov.au's copyright page, as last read, allows download and reproduction in unaltered form
  for personal, non-commercial or in-organisation use, and not on other websites.

A public repository is "another website", and the current report template has no CC BY
statement, so the files stay out. Neither the December 2026 SSP annex template nor the December
2026 Cloud Controls Matrix is committed either; the code holds only their column names and the
words of their lists, which it must match. Assessors download them from cyber.gov.au. If ASD's
terms are confirmed as CC BY 4.0 for the templates, the files can be added under `docs/` with attribution
("© Commonwealth of Australia, Australian Signals Directorate").

## Controls matrix: what ASD asks for and what we write

The Common Assessment Framework says the matrix holds, for each ISM control: a brief description
of how the control is implemented in the system and how effective it is; the responsibilities
between the organisation and any external service providers; the assessment method used; and the
evidence gathered and its quality. Every outcome, including Not applicable and Not implemented,
needs a written justification.

| ASD asks for | Our column (`ControlsMatrixRow`) | State |
|---|---|---|
| ISM control id | Control, Revision | Matches |
| Control text | Control statement, Applicability | Matches (extra columns) |
| Effectiveness, in the framework's terms | Outcome | Matches: our seven outcomes are the framework's seven (Effective, Ineffective, Alternate control, Not assessed, Not applicable, No visibility, Not implemented) |
| Written justification for every outcome | Justification | Required for every new edit and reject, as for an accept (whose justification is the proposal's). Older decisions without one are exported and listed by `aa export` under "justify" (#173) |
| Description of the control's implementation in the system | Implementation | Matches (#172): written by the assessor in the control's details (`d` on the review screen); the model never proposes it |
| Responsibility: organisation or external provider | Responsibility, Provider | Matches (#172): Organisation, Provider or Shared, and the provider's name for the last two |
| Assessment method: Examine, Interview or Test | Assessment method | Matches (#172): any of the three |
| Evidence gathered | Evidence references | Matches |
| Evidence quality: Excellent, Good, Fair, Poor | Evidence quality | Matches the framework's four terms |
| Assessment degree: Basic, Focused, Comprehensive | none (one per assessment, in the report) | Settled (23 December 2026, #225): one degree for the whole assessment, given with `aa export --degree` and stated in the report draft's 6.1 |
| (not asked for) | Assessor decision, Decided by, Decided at | Ours: the audit trail of who decided what. Keep, or move to a second sheet, at the adviser's choice |

The columns are in this order (the product owner's choice, 19 December 2026, implementation
before outcome): Control, Revision, Control statement, Applicability, Implementation,
Responsibility, Provider, Assessment method, Outcome, Evidence quality, Justification, Evidence
references, Assessor decision, Decided by, Decided at.

The control's details are a record of their own (`ControlDetails` in `@aa/core`), only ever
added, the newest per control counting, sealed in the engagement like a decision; recording them
is audited as `control.details_recorded` with the names of the fields set, never their text.
Like every other exported text, they pass the redaction check before an export is written.

### The second sheet: ASD's SSP annex template

`controls-matrix.xlsx` has a second sheet, "System security plan annex", with the same decided
rows in the columns of ASD's System Security Plan Annex Template (December 2026): Guideline,
Section, Topic, Identifier, Revision, Updated, NC, OS, P, S, TS, Description, Responsibility,
Implementation Status, Implementation Source, Assessment Outcome, Assessment Comments. The CSV
holds the matrix alone. How our outcomes and responsibilities become the template's words, and
why Partially Effective is never written, is in [decision 0012](decisions/0012-ism-december-2026-and-ssp-annex.md).
The template has no column for the implementation description, the assessment method, the
evidence or its quality; those stay on the first sheet.

An annex an entity hands over in this template is read by its Assessment Outcome and Assessment
Comments columns, not its Implementation Status, and matrix lint accepts the template's outcome
words and its principle rows (GOV-01 and the like).

### ASD's Cloud Controls Matrix

ASD's Cloud Controls Matrix (December 2026) is a workbook with an Info sheet, a "Principles"
sheet (Function, Identifier, Topic, Description, then the provider and consumer columns below)
and a "Controls" sheet with one row per ISM control: Guideline, Section, Topic, Identifier,
Revision, Updated, NC, OS, P, S, TS, Description; three scoping columns (Administration
Environment, Cloud Production - Common Controls, Cloud Production - Service Specific) pre-filled
with ASD's guidance; Provider Responsibility, Implementation Status, Comments; and Consumer
Responsibility, Consumer Implementation Required, Consumer Configuration Required, Comments.
The Info sheet names the first Comments "Implementation Comments" (the assessor's comments on the
status) and the second "Consumer Guidance".

Its Implementation Status list is the assessor's outcome, in the framework's seven words written
in title case: Not Assessed (the default, which must not remain when the assessment ends),
Effective, Alternate Control, Ineffective, No Visibility, Not Implemented, Not Applicable. Consumer
Implementation Required and Consumer Configuration Required take Not Assessed, Yes, No, Not
Possible or Not Applicable.

How `aa` reads a matrix in this shape (#225):

| CCM column | What `aa` does with it |
|---|---|
| Identifier | The control id (principle rows, GOV-01 and the like, are not malformed ids) |
| Topic | The control's title |
| Implementation Status | The outcome; matrix lint accepts the title-case words as written |
| Comments (the first) | The justification, read when the sheet has no justification column of its own |
| Description | Not read: the ISM's own text |
| Scoping columns, Provider Responsibility, Consumer Responsibility, Consumer Implementation Required, Consumer Configuration Required, Comments (the second) | Not read; no field in `aa` holds them |

The template's headers are written on two lines in their cells ("Implementation" over
"Status"). The spreadsheet and CSV parsers put every cell on one line, so such a header, or a
Description on several lines, keeps its row whole (#225).

`aa export` does not write a sheet in this shape: the second sheet follows the SSP annex template
above. The CCM's provider and consumer split has no counterpart in the matrix `aa` writes beyond
Responsibility and Provider.

## Report draft: ASD's sections and ours

Our draft is a set of sections for the assessor to paste into ASD's template, not a finished
report (its notice says so). This table maps them.

| ASD template (V1.0 2025) | Our draft section | State |
|---|---|---|
| Front matter: document details (ISM version, control classification, system type, template version), prepared by and for, reviewed and approved by (with signatures), revision history | "Front matter: document details": ISM version, control classification, template version, engagement, when built | Partly. System type, signatures and approval stay the assessor's and the entity's; `aa` never fills them |
| 1 Administrative details: conflict of interest, assessment team | none | Assessor-written; no data in `aa` |
| 2 Consumer guidance and responsibilities | none | Assessor-written |
| 3 Executive summary, 3.1 Strengths and weaknesses | "3 Executive summary", "3.1 and 7.1 Strengths", "3.1 and 7.1 Weaknesses" | Matches; the purpose and the system are a note for the assessor |
| 4 Introduction (background, provider, platform) | none | Assessor-written |
| 5 System details (boundary, dependencies and inheritance, locations, regions, services, applications) | The executive summary's note asks the assessor to describe the system | Assessor-written |
| 6 Assessment details: 6.1 methodology, 6.2 sampling and evidence collection, 6.3 boundary and exclusions | "6.1 Assessment methodology"; "6.2 Sampling and evidence collection" (Evidence name, Evidence type, Evidence description); "6.3 Assessment boundary and exclusions"; "6.3 Limitations" | Matches (#173). The type is the kind the documents-reviewed rule reads from the title or file type, else "Document"; the description holds the document id, version, approval date, marking, file and SHA-256. 6.1 states the assessment degree given with `aa export --degree` (#225), else asks for it; the rest of 6.1 is assessor-written |
| 7 System overview: 7.1 strengths and weaknesses, 7.2 to 7.7 security culture, governance, environments, administration | The 3.1 sections, titled for 7.1 too | 7.2 to 7.7 are assessor-written narrative |
| 7.8 Control overview: four tables (below) | "7.8 Control overview" | Matches (#173), see below |
| 8 Detailed findings, 8.1 Assessment of ISM guidelines | "8.1 Assessment of ISM guidelines": one table per ISM guideline, with outcome, implementation, responsibility, method and justification | Matches (#173) |
| Annex: supporting information; Attachment A: controls matrix | The evidence table of 6.2; the matrix is a separate file | Matches in substance |

ASD's 7.8 tables and ours:

| ASD table | ASD columns | Ours |
|---|---|---|
| Alternate security controls | Control number(s), Description, Description of alternate control | ASD's columns: the Alternate control outcomes, the alternate described by the implementation (else the justification) |
| Controls not implemented due to business decision | Control number(s), Description, Operational requirements rationale and mitigating factors | ASD's columns: Not implemented controls with a business-decision rationale in their details |
| Controls requiring remediation | Control number(s), Description, Recommended remediation, Expected remediation date | ASD's columns: Ineffective, and Not implemented without a business decision; a note counts those with no remediation yet |
| Controls with no visibility | Control number(s), Description, Recommended remediation | ASD's columns; a note counts those with no remediation yet |

The Description column is the ISM control's statement. Every other cell is the assessor's (a
decision or the control's details); the review screen's details form asks for the
business-decision rationale only for Not implemented, a recommended remediation for Ineffective,
Not implemented and No visibility, and a date for the first two.

## Issues

Gaps that need code are filed in milestone v0.2.0 under Phase 7 (#8), next to the adviser's
review in #161:

- #172: controls matrix columns for implementation, responsibility and assessment method. Done.
- #173: report draft sections and control-overview tables in ASD's layout. Done.

## Still open

- **Licence.** Confirm with ASD whether the 2025 templates are under CC BY 4.0 before committing
  them.
- **Review.** The assessor adviser (@nabeel-w, see `.github/CODEOWNERS`) reviews this mapping;
  until then it is the build team's reading of ASD's documents.
