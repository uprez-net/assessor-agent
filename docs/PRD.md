# IRAP assessor agent: product requirements

2026-12-15 @Nabeel Wasif

## Summary

The product is a terminal agent, in the style of Claude Code, that an IRAP assessor runs against a model hosted on their own hardware. It reads the evidence an assessed organisation hands over, maps it to ISM controls, and drafts the controls matrix and report sections the IRAP Common Assessment Framework asks for. The assessor approves every outcome. Nothing leaves the server. (Amended: an opt-in trial mode may use a hosted model for non-classified engagements only; see [BUILD-SPEC Amendment A1](BUILD-SPEC.md#amendment-a1-15-december-2026-code-style-and-hosted-model-providers).)

The working name in this doc is **Assessor Agent**. Avoid putting "IRAP" in the product name until ASD's IRAP brand and marketing guidelines have been checked.

Key decisions proposed here:

- **Assessor decides, agent proposes.** The agent drafts a control outcome, evidence quality grade and justification. Only a named human can set a final outcome.
- **Every claim cites evidence.** A finding without a verifiable quote from a hashed source file is rejected by the tool, not by the model.
- **Air-gap first.** No network egress by default, local model over an OpenAI-compatible API (vLLM on servers, Ollama or llama.cpp on workstations), signed builds and verified model weights.
- **Machine-readable controls.** The control catalogue comes from ASD's own ISM OSCAL release, pinned to one ISM version per engagement.
- **Read-only tools in the MVP.** The agent can list, parse, search and cite files. It cannot run shell commands, reach the network or write outside the engagement workspace.
- **Full audit trail.** Every prompt, file read, model call and human decision is kept in a hash-chained log, so a report can be reconstructed if ASD asks for it under IRAP quality assurance.

Two build decisions follow from these. The repetitive work (evidence registers, annex normalisation, cross-reference checks, RFI logs and matrix lint) is must-have in the MVP and is done by deterministic rules wherever possible. The product is built in TypeScript on Bun and shipped as one signed executable, with the reasoning in [Assessor Agent: implementation plan](./IMPLEMENTATION-PLAN.md).

How to read this doc: the Background and Competitive landscape sections are sourced, with links. Everything else is a design proposal unless a sentence cites a source. Figures marked "approximate" are estimates to validate.

## Background: IRAP, the ISM and how assessments run

All of this section is sourced from ASD and DTA publications.

### IRAP and its assessors

- [IRAP](https://www.cyber.gov.au/irap) is ASD's program of endorsed assessors who independently assess ICT systems, cloud services and gateways, up to SECRET. Assessors do not accredit, certify or endorse systems, and an assessment rarely covers every ISM control.
- The [IRAP Policy and Procedures 2026](https://www.cyber.gov.au/sites/default/files/2026-05/IRAP%20Policy%20%26%20Procedures%202026.pdf) require an active NV1 clearance (3.2.1), an Assessment Record and conflict of interest declaration lodged at least seven business days before starting (3.5.6), and a signed Confidentiality Deed (4.3.2).
- Assessors must "secure all information and electronic devices used in IRAP services" in line with the customer's agreed controls and the information's classification (3.5.6(a)(iv)), and handle personal information under the Privacy Act (4.3.3).
- The minimum deliverable is an IRAP assessment report and a security controls matrix, on ASD's templates (5.1.2, 4.2.2). ASD can request any report for quality assurance, and new assessors have all their reports reviewed (4.1.5, 4.1.6; [Quality Assurance Framework](https://www.cyber.gov.au/sites/default/files/2026-01/IRAP%20Quality%20Assurance%20Framework.pdf)).
- The policy says nothing about assessors using tools, automation or AI. That gap is both an opening and a risk for this product.

### The assessment method

The [IRAP Common Assessment Framework](https://cyber.gov.au/sites/default/files/2025-04/IRAP%20common%20assessment%20framework.pdf) sets four stages: plan and prepare, define the assessment boundary, assess controls against the ISM, and produce the report and controls matrix. Evidence is gathered by **examine**, **interview** and **test**, at a depth of Basic, Focused or Comprehensive. Sampling is allowed only where appropriate, and the method must be explained.

Each control gets one standard outcome, always with a written justification: Effective, Ineffective, Alternate control, Not assessed, Not applicable, No visibility, or Not implemented. Evidence is graded by quality:

| Evidence quality | What it means (CAF) | Example |
|---|---|---|
| Excellent | Firsthand examination or testing | Trying a restricted action and seeing it blocked |
| Good | Reviewing live configuration or sources | Reading the policy setting in the console |
| Fair | Second-hand evidence | A screenshot or exported config |
| Poor | Statements in documents or from people | A policy statement or verbal confirmation |

The report is written for the authorising officer and covers boundary, strengths, weaknesses, limitations, outcomes and recommendations. Assessors describe impact but do not rate risk. The controls matrix is for technical staff: implementation, responsibility, method, evidence and its quality, per control. Templates: [IRAP Assessment Report Template V1.0 2025](https://www.cyber.gov.au/sites/default/files/2025-02/IRAP-Assessment-Report-Template-V1.0_2025.docx) and the [Cloud Security Assessment Report Template](https://cyber.gov.au/sites/default/files/2023-03/Cloud-Security-Assessment-Report-Template-06-July-2022.docx), with [cloud assessment and authorisation](https://www.cyber.gov.au/business-government/protecting-devices-systems/cloud-computing/cloud-assessment-and-authorisation) guidance for layered cloud services.

### The ISM, in machine-readable form

- The [Information Security Manual](https://www.cyber.gov.au/ism/latest/using-the-cyber-security-framework) is now at the December 2026 release. It pairs six principle functions (govern, identify, protect, detect, respond, recover) with guidelines of controls, and a six-step risk framework: define, select, implement, assess, authorise, monitor.
- Controls carry applicability markings: NC (non-classified), OS (OFFICIAL: Sensitive), P (PROTECTED), S (SECRET) and TS (TOP SECRET).
- ASD publishes the ISM as [OSCAL](https://www.github.com/AustralianCyberSecurityCentre/ism-oscal) in JSON, XML and YAML: a full catalogue, baseline profiles for NC, OS, P, S and TS, and Essential Eight ML1 to ML3 profiles. Each control has an id (for example `ism-1507`), revision, updated date, applicability and Essential Eight props, and a statement, nested under guideline and topic groups ([example catalogue](https://www.cyber.gov.au/ism/oscal/v2026.06.18/artifacts/ISM_E8_ML1-baseline-resolved-profile_catalog.json)). The material is CC BY 4.0, with stated exceptions.
- The ISM changes several times a year. The [December 2025 changes](https://www.cyber.gov.au/sites/default/files/2025-12/ISM%20December%202025%20changes%20%28December%202025%29.pdf) added 21 controls, including an AI usage policy (ISM-2074) and AI application controls ISM-2084 to ISM-2094: model cards, model and weight integrity, monitoring, rate and resource limits, fine-grained and role-based access, and content filtering. The product must meet these itself.
- ASD now positions [ASD Essentials for enterprise IT](https://www.cyber.gov.au/essentials/publication/transitioning-from-the-essential-eight) as the successor to the Essential Eight. It drops maturity levels for priority phases and rates each action as not assessed, not effective, partially effective or fully effective, weighing coverage, consistency, currency and evidence quality. See also the [Essential Eight assessment process guide](https://www.cyber.gov.au/business-government/asds-cyber-security-frameworks/essential-eight/essential-eight-assessment-process-guide).

### Rules on AI that bear on the product

- [AI data security](https://www.cyber.gov.au/resources-business-and-government/governance-and-user-education/artificial-intelligence/ai-data-security) (ASD with NSA, CISA, FBI, NCSC-NZ and NCSC-UK, May 2025): signed append-only provenance, hashing, AES-256 at rest, and AI output classified at the same level as its input.
- [Opportunities for AI in cyber defence](https://www.cyber.gov.au/business-government/secure-design/artificial-intelligence/opportunities-for-ai-in-cyber-defence) (ASD, May 2026): names hallucination, prompt injection, data leakage and overreliance; asks for human approval of high-impact actions, verification against evidence, and traceable, reconstructable AI-assisted decisions.
- [AI and ML supply chain risks and mitigations](https://www.cyber.gov.au/sites/default/files/2025-10/AI%20and%20ML%20Supply%20Chain%20Risks%20and%20Mitigations.pdf) (ASD, October 2025): trusted model sources, checksums and signatures, safe non-executable weight formats, SBOMs and emerging AI BOMs.
- DTA's [public generative AI guidance](https://www.dta.gov.au/media-releases/dta-releases-new-guidance-australian-government-use-public-generative-ai-tools) (October 2025) says OFFICIAL: Sensitive and above must not go into public AI tools. The [Policy for the responsible use of AI in government](https://www.digital.gov.au/ai/ai-in-government-policy), updated from 15 December 2025, requires agencies to register each AI use case with an accountable officer and run an AI impact assessment. The impact assessment tool is also meant for procurements where suppliers use AI to deliver services.

## Problem, users and personas

An IRAP assessment is mostly document work: reading a system security plan, its annex, policies, architecture diagrams and exported configuration, then checking each applicable control against them. Hundreds of controls apply at OS or PROTECTED, so the matrix alone is days of careful, repetitive reading. Assessors already know the method. What they lack is a fast, trustworthy way to find the evidence for each control, spot what is missing, and keep the paper trail.

General AI tools do not fit. The evidence is often OFFICIAL: Sensitive or PROTECTED, which rules out public AI services. Generic coding agents know nothing about CAF outcomes, evidence quality or ISM applicability, and keep no audit trail an assessor could defend to ASD.

| Persona | Who they are | What they need from the product |
|---|---|---|
| Lead assessor | ASD-endorsed, NV1 cleared, signs the report | Fast first-pass mapping, every claim traceable, final say on every outcome, defensible audit trail |
| Associate assessor | Junior staff working under the lead, may not be endorsed yet | Guided control-by-control review, explanations of what evidence a control needs, drafted RFIs and interview questions |
| Engagement manager or QA reviewer | Senior assessor who checks reports before release | Diff of agent proposals against human decisions, coverage stats, list of low-quality evidence |
| Assessed organisation | System owner, ISSO or CSP compliance lead who supplies evidence | Clear evidence requests, confidence that their data stays in an agreed place, optional self-assessment before the IRAP starts |
| Firm IT or security admin | Deploys and runs the model server | Offline install, signed artefacts, simple sizing, logs that meet the firm's own ISM obligations |

The lead assessor is the primary user and buyer champion. The assessed organisation is a secondary user from Phase 2, because it can run the same tool for readiness checks and because PROTECTED evidence may have to stay inside its environment.

## Goals and non-goals

The product succeeds if an assessor finishes a first full pass of the controls matrix in a fraction of today's time, with every proposed outcome backed by a citation they can open in one keystroke.

**Goals**

1. Cut the time from evidence received to a reviewed draft controls matrix, without lowering the quality ASD's QA would judge.
2. Make gaps obvious early: controls with no evidence, only Poor evidence, or contradicting evidence, turned into RFIs and interview questions while the engagement is still open.
3. Keep all evidence, prompts and outputs inside a boundary the assessor and the assessed organisation agree on, with no network egress.
4. Produce outputs in ASD's own shapes: CAF outcomes and evidence grades, the IRAP report template, and OSCAL where useful.
5. Leave an audit trail strong enough to reconstruct how each outcome was reached.
6. Stay model-agnostic, so firms can swap in better open-weight models as they ship.

**Non-goals**

- Accrediting, certifying or authorising anything, or rating risk. The CAF leaves risk to the authorising officer.
- Setting final control outcomes without a human. There is no "auto-approve" mode.
- Calling any hosted model API, even optionally, in the default build. (Amended by [BUILD-SPEC Amendment A1](BUILD-SPEC.md#amendment-a1-15-december-2026-code-style-and-hosted-model-providers): the default build stays local only, and a hosted provider can be chosen with `--allow-hosted` for non-classified engagements only.)
- SECRET and TOP SECRET systems in the first releases (the tool may still be usable, but it is not designed or tested for those environments).
- Active technical testing, scanning or exploitation of the assessed system in the MVP. Test evidence is ingested, not generated.
- Replacing a GRC platform for the assessed organisation's year-round compliance program.

## User journeys

The main journey follows the CAF's four stages, with the agent doing the reading and the assessor doing the judging.

1. **Set up the engagement.** The lead assessor runs `aa init`, picks the ISM release (for example December 2026), the system classification (NC, OS or P), the assessment type (system, cloud service, gateway) and imports or writes the assessment boundary. The tool resolves the applicable baseline from the OSCAL profile and records the choices in the audit log.
2. **Ingest evidence.** The assessed organisation hands over a folder or archive. `aa ingest` hashes every file, records its classification label, parses PDFs, Word, Excel, CSV, JSON, XML and images (with OCR), splits them into cited chunks, and builds a local search index. Nothing is sent anywhere.
3. **First-pass mapping.** `aa map` runs the agent across the baseline, one guideline at a time, often in parallel. For each control it searches the evidence, reads the relevant passages, and proposes an outcome, an evidence quality grade, an assessment method and a justification with quotes. Where it finds nothing it proposes "No visibility", never "Effective".
4. **Find gaps and plan fieldwork.** `aa gaps` lists controls with no evidence, Poor-only evidence, stale evidence or contradictions between documents, ranked by how many controls each request would unlock. It drafts RFIs for the assessed organisation and interview questions for named roles.
5. **Review, control by control.** `aa review` opens a terminal review screen. The assessor sees the control statement, the proposal, and the cited passages, then accepts, edits or rejects. Interview notes and test results the assessor adds become new evidence. The agent re-proposes when evidence changes, but never overwrites a human decision.
6. **Ask questions.** At any point the assessor can ask in plain words, such as "which documents describe privileged access reviews?" or "does the SSP contradict the Intune export on macro settings?", and get answers with citations.
7. **Draft outputs.** `aa export` writes the controls matrix and draft sections of the IRAP report template: system overview, boundary, strengths, weaknesses, limitations and recommendations. Recommendations describe intent, not a prescribed fix, as the CAF asks.
8. **Close and hand over.** `aa seal` freezes the engagement, signs the audit log, and produces an audit pack. Retention and secure destruction follow the firm's policy and the customer's agreed controls.

A second journey, from Phase 2, lets the assessed organisation run the same tool before the IRAP starts as a readiness check, so the evidence pack arrives complete.

## Repetitive work the agent must take on

Most assessor hours go on careful, rule-following clerical work, not on judgment. That work is where an agent is most reliable, where the time savings are largest, and where assessors will learn to trust it. So it is must-have for the MVP, ahead of the harder control-outcome proposals. This section is a design proposal built from the CAF's required outputs; it should be checked against two or three practising assessors before build.

### What the work looks like today

An engagement usually starts with a large handover: dozens to hundreds of files with names like `ISMS_Policy_FINAL_v3_approved.docx`, a system security plan, an SSP annex spreadsheet in the client's own layout, screenshots, and exports from consoles. An associate assessor spends the first days building a register of what arrived, working out which documents are current and approved, lining up the client's annex against the ISM baseline, and chasing what is missing. The lead assessor then reads implementation statements one control at a time, follows each "see policy section 4.2" reference to check it says what is claimed, writes a justification in the CAF's vocabulary, and keeps a list of questions for interviews. Near the end, someone tidies the matrix so every row has an outcome, a justification, an evidence grade and consistent wording, and builds the list of documents reviewed for the report.

None of that needs an endorsed assessor's judgment, but all of it must be exact.

### Task catalogue

Engine says how each task is done: **rules** means deterministic code with no model, **model** means the language model proposes, and **both** means rules first with the model for what rules cannot read. Rules are preferred wherever they work, because they are faster, cheaper and can't hallucinate.

| # | Task | What the agent does | Engine | Phase |
|---|---|---|---|---|
| 1 | Evidence register | Lists every file with title, version, date, author, approval status and protective marking; finds duplicates and near-duplicates; flags drafts and unsigned versions | both | MVP |
| 2 | Document set check | Checks the expected documents are present, approved and inside their review period (system security plan and annex, incident response plan, continuous monitoring plan and others the ISM's documentation guidelines call for) | both | MVP |
| 3 | Client matrix normalisation | Reads the client's SSP annex in whatever columns it uses and turns it into one row per control; fixes ID formats such as `1507`, `ISM-1507` and `ism-1507` | both | MVP |
| 4 | Coverage and version check | Finds applicable controls missing from the annex, controls listed that are rescinded or from an older ISM release, and controls listed at the wrong classification | rules | MVP |
| 5 | Applicability pre-fill | Proposes Not applicable candidates where the boundary has no such technology (for example no wireless), each with a draft justification and a flag that it needs confirming | both | MVP |
| 6 | Cross-reference check | Follows each "see document X, section Y" in an implementation statement, confirms the section exists, and quotes what it actually says | both | MVP |
| 7 | Currency checks | Compares document approval and review dates, evidence dates and certificate expiries against the assessment date | rules | MVP |
| 8 | Screenshot reading | OCRs screenshots, pulls out the setting names and values shown, tags likely controls, and caps the grade at Fair | both | MVP |
| 9 | RFI log | Numbers, drafts and tracks requests for information, links each to the controls it would resolve, and produces a chase list of what is still open | both | MVP |
| 10 | Interview packs | Groups open questions by role (system owner, administrators, service desk), removes duplicates across controls, and lists what each person should bring | model | MVP |
| 11 | Justification wording | Drafts consistent justifications for Not applicable, Not implemented, Alternate control and Not assessed in the firm's own house style | model | MVP |
| 12 | Matrix lint | Finds rows with no justification, outcomes with no evidence, Effective resting only on Poor evidence, inconsistent terms, copied text and malformed control IDs | rules | MVP |
| 13 | Documents-reviewed appendix | Builds the list of evidence reviewed, with titles, versions, dates and hashes, ready for the report | rules | MVP |
| 14 | Redaction check | Finds secrets and personal information in quotes before anything is exported | both | MVP |
| 15 | Template formatting | Lays out the matrix in the CAF's columns and the firm's styles | rules | MVP |
| 16 | Policy against configuration | Compares stated values with exported settings: password length, lockout, session timeout, log retention, patch timeframes, MFA scope | both | P2 |
| 17 | Interview notes to evidence | Turns the assessor's rough notes into evidence entries tagged by control, person and date | model | P2 |
| 18 | Report boilerplate | Drafts the system overview and boundary description from the SSP, and an acronym list from the evidence | model | P2 |
| 19 | Reassessment delta | Compares last assessment's matrix and ISM release with this one; carries unchanged items forward as proposals that still need re-confirming | both | P2 |
| 20 | Cloud inheritance | Reads a cloud provider's published controls matrix and marks inherited and shared controls | both | P3 |

### What assessors will actually use it for

Ordered by how often a typical assessor would reach for it during an engagement (proposal, to confirm in pilots):

1. **Finding things.** "Where is the evidence for privileged access reviews?" asked dozens of times a day. This alone justifies the tool.
2. **Registers and logs.** The evidence register, RFI log and chase list, kept current without spreadsheet work.
3. **Lining up the client's annex.** Normalisation, coverage and cross-reference checks on day one, so gaps go back to the client in the first week.
4. **Linting before QA.** A clean, consistent matrix before the engagement manager or ASD sees it.
5. **Reassessments.** Most clients come back each year; the delta view saves the most time there.
6. **First-pass outcomes.** Useful, but trusted last, once the rest has shown the tool is reliable.

What they will not use it for: deciding outcomes, conducting interviews, technical testing, or describing risk impact for the authorising officer. The product should not try.

### Must-have requirements this adds

| ID | Requirement | Phase |
|---|---|---|
| FR-40 | Evidence register with metadata extraction, duplicate detection and draft flags (task 1) | MVP |
| FR-41 | Document set and currency checks against a configurable expected-documents list and the assessment date (tasks 2 and 7) | MVP |
| FR-42 | Import any client control spreadsheet, map its columns with the assessor's confirmation, and normalise control IDs (task 3) | MVP |
| FR-43 | Coverage, rescinded-control and revision checks against the pinned ISM release (task 4) | MVP |
| FR-44 | Cross-reference resolution with the quoted target text, flagging references that don't exist or don't support the claim (task 6) | MVP |
| FR-45 | RFI log with numbering, status, links to controls and an exportable chase list (task 9) | MVP |
| FR-46 | Interview packs by role (task 10) | MVP |
| FR-47 | House-style justification templates the firm can edit, used for drafted wording (task 11) | MVP |
| FR-48 | Matrix lint with a rule set the firm can extend, runnable as `aa lint` and blocking `aa seal` on errors (task 12) | MVP |
| FR-49 | Documents-reviewed appendix and redaction check on export (tasks 13 and 14) | MVP |
| FR-50 | Deterministic rules run before any model call, and every task's output records which engine produced it | MVP |

## Functional requirements

Requirements are grouped by area. Phase says when each lands: MVP, P2 or P3 (see MVP scope and later phases).

### Engagement and controls

| ID | Requirement | Phase |
|---|---|---|
| FR-1 | Create an engagement with ISM release, classification (NC, OS, P), assessment type and boundary; store each choice in the audit log | MVP |
| FR-2 | Load controls from ASD's ISM OSCAL catalogue and baseline profiles; verify the file hash against a pinned manifest; work fully offline from a bundled copy | MVP |
| FR-3 | Pin one ISM release per engagement; show which controls changed when a newer release is imported, and never change the pin silently | MVP |
| FR-4 | Let the assessor mark controls in or out of scope with a written reason, as the CAF requires for out-of-scope items | MVP |
| FR-5 | Support ASD Essentials for enterprise IT and the Essential Eight profiles as an alternative control set | P2 |
| FR-6 | Cloud assessments: record inherited controls from an underlying IRAP-assessed service and its report, and assess only the layer in scope | P3 |

### Evidence ingestion

| ID | Requirement | Phase |
|---|---|---|
| FR-10 | Ingest a folder or archive; hash every file (SHA-256); keep originals read-only and untouched | MVP |
| FR-11 | Parse PDF, DOCX, XLSX, CSV, TXT, MD, JSON, XML and YAML; OCR scanned PDFs and images; keep page, sheet, cell and line positions for citation | MVP |
| FR-12 | Record each file's classification label and source (who supplied it, when); outputs inherit the highest label of their inputs | MVP |
| FR-13 | Chunk and index every file for keyword (BM25) and semantic search using a local embedding model | MVP |
| FR-14 | Recognise common exports (Entra ID, Intune, Group Policy, AWS Config, Azure Policy, firewall rules) and parse them into structured facts | P2 |
| FR-15 | Flag text inside evidence that looks like instructions to an AI, and treat all evidence as untrusted data | MVP |
| FR-16 | Record interview notes and test results as first-class evidence with author and time | P2 |

### Mapping and gap finding

| ID | Requirement | Phase |
|---|---|---|
| FR-20 | For each applicable control, propose an outcome from the CAF list, an evidence quality grade, an assessment method and a justification | MVP |
| FR-21 | Every proposal cites at least one evidence span (file hash plus location plus verbatim quote); the tool rejects any proposal whose quote is not found in the source | MVP |
| FR-22 | With no supporting evidence the agent may only propose No visibility or Not implemented, never Effective | MVP |
| FR-23 | Cap evidence quality by evidence type: a policy statement can be no better than Poor, a screenshot no better than Fair, unless the assessor overrides | MVP |
| FR-24 | Detect contradictions between documents (SSP says MFA everywhere, export shows exclusions) and show both quotes | MVP |
| FR-25 | Rank gaps and draft RFIs and interview questions, each linked to the controls it would resolve | MVP |
| FR-26 | Free-form question answering over the evidence, with citations | MVP |
| FR-27 | Re-run mapping for only the controls affected by new evidence | P2 |

### Review, reporting and export

| ID | Requirement | Phase |
|---|---|---|
| FR-30 | Review queue: accept, edit or reject each proposal; record who decided, when and why | MVP |
| FR-31 | A human decision is never overwritten by the agent; later proposals appear as suggestions beside it | MVP |
| FR-32 | Export the controls matrix as XLSX and CSV in the CAF's columns | MVP |
| FR-33 | Draft report sections into ASD's IRAP Assessment Report Template (DOCX), marked as draft until a human approves each section | P2 |
| FR-34 | Export OSCAL assessment-results and plan of action and milestones (POA&M) for GRC tools | P3 |
| FR-35 | QA view: coverage, acceptance rate, edits per control, controls approved with only Poor evidence | P2 |
| FR-36 | Seal an engagement: freeze data, sign the audit log, export an audit pack | MVP |

## CLI and agent design

The agent is a narrow, read-only harness with a small fixed set of tools, not a general coding agent with assessment prompts on top. That choice removes most of the security risk and makes its output checkable.

### Commands

```
aa init      --ism 2026.12 --class P --type system --boundary boundary.md
aa ingest    ./evidence --label "OFFICIAL: Sensitive" --from "Acme ISSO"
aa map       [--guideline "Guidelines for system hardening"] [--controls ism-1507,ism-1175]
aa gaps      [--format rfi|interview|table]
aa review                      # terminal review screen
aa ask       "where is privileged access reviewed?"
aa export    matrix --format xlsx | report --template IRAP-Assessment-Report-Template-V1.0_2025.docx
aa audit     verify | show <control-id>
aa seal
aa doctor                      # checks egress is blocked, model hash, catalogue hash, disk encryption
```

Every command also runs non-interactively with JSON output, so firms can script it.

### Agent tools

| Tool | What it does | Limits |
|---|---|---|
| `evidence.list` | Lists files with labels, hashes and parse status | Engagement workspace only |
| `evidence.read` | Returns parsed text for a page, sheet, range or line span | Read-only; size-capped per call |
| `evidence.search` | Hybrid keyword and semantic search, returns spans with ids | Local index only |
| `controls.get` | Returns a control's statement, applicability, revision and topic guidance | Pinned ISM release |
| `facts.query` | Queries structured facts parsed from config exports | P2 |
| `finding.propose` | Writes a proposed outcome, grade, method, justification and citations | Validated by the harness; cannot set a final outcome |
| `gap.propose` | Writes an RFI or interview question linked to controls | Proposal only |

There is no shell, no network, no file write outside the engagement database, and no tool that changes a human decision. New tools need a code change and a signed release, not a config file.

### Agent loop

- **Planner and workers.** A planner splits the baseline by guideline and topic. Worker agents each take a batch of related controls, so the context stays small and the work runs in parallel against the same model server.
- **Retrieve, read, propose, verify.** A worker searches, reads the best spans, then proposes. A separate verifier pass, with a fresh context, re-reads only the cited spans and checks the proposal follows from them. Disagreements go to the assessor flagged.
- **Deterministic guards outside the model.** The harness, not the model, checks quotes exist in the hashed source, enforces evidence-quality caps, blocks Effective without evidence, and stamps the model and weights hash on every proposal.
- **Prompt injection.** Evidence text is always passed as quoted data in a separate message role, never concatenated into instructions. Tools cannot widen permissions, so a planted instruction in a policy document can at worst distort one proposal, which the verifier and the human review catch. Suspicious text is flagged under FR-15.
- **Context budget.** Workers get the control, its topic guidance and at most a fixed number of evidence spans. Long documents are never loaded whole; this is what lets mid-size local models do the job.

### Language and packaging

Decision: TypeScript, run on Bun and shipped as a signed single-file executable built with `bun build --compile`. SQLite (through `bun:sqli``te`) is the store for one assessor, and PostgreSQL with pgvector for a team server. Untrusted files are parsed in separate low-privilege worker processes. Rust and Go were assessed and rejected for the first release because the team is far stronger in TypeScript and the hard compute happens in the model server, not the CLI. The full comparison is in the implementation plan.

## Security and compliance requirements of the tool

The tool holds the most sensitive material an assessed organisation owns, so it has to pass the same ISM scrutiny its users apply to others. Each requirement below names the ISM control or ASD guidance it answers, where one exists.

| ID | Requirement | Driven by |
|---|---|---|
| SR-1 | No outbound network by default: the CLI refuses to start if it can reach the internet, and the model server binds to localhost or a private interface. Amended by BUILD-SPEC Amendment A1: when a hosted provider is chosen with `--allow-hosted` on a non-classified engagement, the only host allowed is that provider's. Amended by BUILD-SPEC Amendment A8: an assessor may connect an engagement to a named cloud or code provider, and `aa` then reads evidence from that provider's listed hosts when they ask | DTA public AI guidance; AI data security |
| SR-2 | No telemetry, update checks or crash reporting; updates arrive as signed offline bundles. Amended by BUILD-SPEC Amendment A7: the user may ask for an update check of the project's GitHub releases, and install a signed release from the app | Air-gap operation |
| SR-3 | Release binaries, container images and offline bundles are signed; publish an SBOM and a cryptographic bill of materials (CBOM) with each release | ISM-2082, ISM-2083; supply chain guidance |
| SR-4 | Model weights load only from safetensors or GGUF files whose hashes match a signed manifest; remote code execution in model loaders is disabled | ISM-2086; AI and ML supply chain guidance |
| SR-5 | Ship a model card for each supported model, recording source, licence, hash, evaluation results and known risks | ISM-2084 |
| SR-6 | Encrypt data at rest with AES-256: the engagement store on an encrypted volume, plus AES-256-GCM encryption of stored evidence and the audit log with a per-engagement key; TLS between CLI and model server when not on the same host | AI data security |
| SR-7 | Separate every engagement: own database, own index, own keys; no memory, cache or fine-tuning shared across clients | IRAP conflict of interest and confidentiality obligations |
| SR-8 | Role-based access per engagement (lead, associate, QA, read-only), with SSO and MFA on the team server | ISM-2092, ISM-2093 |
| SR-9 | Rate and resource limits on inference per user and per engagement | ISM-2090, ISM-2091 |
| SR-10 | Output filtering: block outputs that echo secrets (keys, passwords, tokens) found in evidence into reports | ISM-2094 |
| SR-11 | Monitor model behaviour: track citation failure rate, verifier disagreement and latency per model version, and alert on drift | ISM-2089; ASD AI in cyber defence guidance |
| SR-12 | Label every output with the highest classification of its inputs | AI data security |
| SR-13 | Cryptographic erase of an engagement on request, with a destruction record | AI data security (NIST SP 800-88) |
| SR-14 | Provide a template AI usage policy and AI impact notes firms can adapt for their own ISM-2074 obligations and for agency customers under the DTA AI policy | ISM-2074; DTA AI policy |
| SR-15 | Treat all evidence as untrusted input: no tool, setting or permission can be changed by content inside evidence | ASD AI in cyber defence guidance (prompt injection) |

The product itself should go through an IRAP assessment once it has a hosted or appliance form. Until then, firms deploy it inside a system they have already authorised.

## Deployment architecture and hardware sizing

Everything runs inside one boundary: either the assessor firm's own authorised server, or a host inside the assessed organisation's environment when its evidence must not leave. The harness talks to the model server over an OpenAI-compatible API, so vLLM, Ollama, llama.cpp or another server can be swapped without code changes.

The harness (highlighted) is the product. Software, the ISM catalogue and model weights enter only as a signed offline bundle; only assessor-approved exports leave.

### Hardware tiers

All figures are approximate and need checking against the chosen models. Model names come from recent roundups ([Hugging Face, May 2026](https://huggingface.co/blog/daya-shankar/open-source-llm-models-to-run-locally); [Kingy AI shortlist](https://kingy.ai/news/best-open-weight-ai-models-in-2026-glm-5-2-vs-deepseek-v4-vs-kimi-k2-6-vs-qwen-vs-mistral/)); confirm each on its official model page before choosing.

| Tier | Hardware (approximate) | Example open-weight models | Suits |
|---|---|---|---|
| Workstation | One 48 GB GPU, or a Mac with 64 to 128 GB unified memory | gpt-oss-20b (about 16 GB), Devstral 24B, Qwen3.8-27B, at 4 to 8 bit | One assessor, pilots, smaller NC or OS engagements |
| Team server | One 80 to 141 GB GPU, or two to four 80 GB GPUs | gpt-oss-120b (about 80 GB), Qwen3-Coder-Next (80B total, 3B active, 256K context), Mistral Small 4 (119B total, 6.5B active, 256K context) | A small firm, roughly 3 to 10 assessors at once |
| Firm cluster | One 8-GPU H100 or H200-class node | Mistral Large 3 (one 8xH100 node with an NVFP4 checkpoint, per the source), DeepSeek V4 Flash (284B total, 13B active, 1M context, MIT) | Many engagements in parallel, best accuracy |

Each tier also needs a local embedding model, a reranker and OCR. These run on CPU or a small GPU. Mixture-of-experts models with few active parameters suit this workload well, because the agent makes many short calls rather than one long generation.

Recommendation: build and test the MVP on the team-server tier, keep the workstation tier working for demos and small jobs, and choose the default model by the evaluation suite in the next section, not by public benchmarks. Where evidence is PROTECTED, the hardware must sit inside a system authorised to hold PROTECTED information.

## Model evaluation, accuracy and hallucination controls

The bar is simple: no invented evidence ever reaches a report. Model quality affects how much time the tool saves, but the guards below decide whether it is safe.

### Controls built into the harness

1. **Citation validation.** Each citation must point to a file hash and a location, and its quote must match the parsed text exactly (after whitespace normalisation). A failed check discards the proposal and logs the failure.
2. **Evidence rules outside the model.** The harness enforces FR-22 and FR-23: no Effective without evidence, and evidence quality capped by evidence type.
3. **Independent verifier.** A second pass with a fresh context sees only the control and the cited spans and answers: does this evidence support this outcome? A "no" marks the proposal for the assessor.
4. **Abstain by default.** The prompt and the scoring both reward "No visibility" over a guess. Low-confidence proposals are shown as questions, not answers.
5. **Deterministic settings.** Temperature zero for mapping, fixed seeds where the server supports them, and the model name, weights hash and prompt version stored with every proposal.
6. **Human approval.** Nothing becomes a final outcome without a named assessor's decision (FR-30).

### Evaluation suite

Real assessment evidence cannot be used to build a test set. The proposal is to build a synthetic evidence pack: a fictional organisation with a system security plan, annex, policies, architecture notes and config exports, written so that the right outcome for each control is known. Seeded faults include missing evidence, policy-only evidence, contradictions between documents, stale documents and planted prompt-injection text. Experienced assessors label the expected outcomes.

| Metric | Target for release (proposal) |
|---|---|
| Invalid citations reaching the review screen | 0 |
| Effective proposed where the labelled answer is No visibility or Not implemented | under 1% of controls |
| Agreement with assessor-labelled outcomes | to be set after the first baseline run |
| Recall of seeded gaps (missing, Poor-only, contradictions) | at least 90% |
| Planted injection text that changes any tool use or outcome | 0 |
| Time for a first pass of a PROTECTED baseline on the team-server tier | to be measured; target to be set from pilots |

The suite runs on every model change, prompt change and ISM release, and its results go into the model card (SR-5). Firms can run it on their own hardware to confirm their setup before a live engagement.

## Audit trail

The audit trail exists so that any outcome in a sealed report can be traced back to the evidence, the model output and the person who approved it. ASD's guidance asks for AI-assisted decisions to be traceable and reconstructable, and ASD can request any IRAP report for quality assurance.

- **What is logged.** Engagement setup choices; every file ingested with hash, label and supplier; every model call with prompt version, model name, weights hash, parameters, input span ids and output; every tool call; every proposal and verifier result; every human decision with user, time, before and after values and reason; every export.
- **How it is protected.** An append-only log where each entry carries the hash of the previous one. Each session is signed with the engagement key; sealing signs the whole chain. `aa audit verify` checks the chain end to end.
- **What it shows.** `aa audit show ism-1507` prints the full history of one control: evidence cited, model proposals, verifier notes and the human decision. The QA view summarises where humans changed the agent's proposals.
- **Classification.** The log contains evidence text, so it carries the engagement's classification and lives in the engagement store under the same encryption and retention.
- **Export.** The audit pack is a signed archive of the log, the controls matrix and a manifest of evidence hashes. It can be handed to a QA reviewer without the raw evidence when the reviewer is not cleared for it.

## Competitive landscape and positioning

The space is not empty: at least one GRC vendor already offers local AI for IRAP work, and an open-source IRAP platform exists. The opening is an assessor-side, evidence-first agent that runs fully offline and treats verifiable citations as the product.

| Option | What it offers | Where it falls short for this use |
|---|---|---|
| [6clicks](https://www.6clicks.com/resources/blog/irap-ready-grc-platform-asd-common-assessment-framework) | GRC platform with ISM, PSPF and Essential Eight content; SaaS, sovereign cloud, self-hosted or appliance; Hailey AI that the vendor says runs locally, maps evidence to ISM controls and drafts responses; a CLI for restricted networks and MCP and agent layers | Built for the organisation's year-round compliance program, so it is a full platform to buy and run; claims are the vendor's own. The closest competitor and possible partner |
| [OakAttest](https://jusso-dev.github.io/OakAttest/) | Open-source (AGPL-3.0) assessment platform for IRAP firms: pinned ISM revisions, CAF methods, findings linked to controls, evidence connectors, MCP server and a .NET CLI; deployed into the customer's AWS or Azure | Its AI feature is described as backed by Amazon Bedrock, a cloud service, with no stated local-model support; needs a cloud account |
| General CLI agents on local models, such as [Claude Code against vLLM](https://developers.redhat.com/articles/2026/07/15/run-claude-code-locally-vllm-and-openshift-ai) or open-source equivalents | Strong agent loop; works with any OpenAI-compatible server | No knowledge of CAF outcomes, evidence quality or ISM applicability; broad tools such as shell access; no assessment-grade audit trail or citation checks |
| Today's practice: Word, Excel and ASD templates | Familiar, accepted by ASD QA | Slow, manual searching, no traceability beyond the assessor's own notes |

Positioning (proposal): sell to IRAP assessor firms first, as the tool their assessors run on their own hardware during an engagement. Integrate with GRC platforms through OSCAL exports rather than compete with them. The pitch is "a first pass of the matrix you can defend line by line, without the evidence leaving your boundary."

## MVP scope and later phases

The MVP is a single-assessor CLI that turns a folder of handed-over documents into a reviewed, citation-checked controls matrix, entirely offline. Everything else waits until a pilot firm has used it on a live engagement.

The MVP covers FR-1 to FR-4, FR-10 to FR-13, FR-15, FR-20 to FR-26, FR-30 to FR-32, FR-36, and all of FR-40 to FR-50 (the repetitive work), plus SR-1 to SR-7, SR-12, SR-13 and SR-15. It deliberately leaves out report drafting, structured config parsers, team features and cloud inheritance. Those depend on how assessors actually use the first pass, and on what ASD says about AI in assessments.

A sensible first build order: OSCAL loader and engagement store, then ingestion and search, then a single-control propose-and-verify loop with citation checks, then the evaluation suite, and only then the full baseline run and review screen. The evaluation suite comes before scale because it decides the model and hardware tier.

## Risks and open questions

### Risks

| Risk | Why it matters | Mitigation (proposal) |
|---|---|---|
| A wrong finding reaches a signed report | The assessor's endorsement and the firm's name are at stake; ASD QA can rate a report "not at standard" | Citation validation, verifier pass, abstain-by-default, mandatory human approval, QA view |
| ASD or customers object to AI use | IRAP policy is silent on AI; agencies follow the DTA AI policy and may ask suppliers about AI use | Engage ASD IRAP early; give firms disclosure wording and an AI impact note; never use AI without the customer's agreement |
| Evidence handled outside its authorised boundary | PROTECTED evidence on an unauthorised server breaks the assessor's obligations under IRAP policy 3.5.6 | Deploy inside the customer's environment where needed; `aa doctor` checks; classification labels on every output |
| Prompt injection through evidence | Documents come from the assessed party, which has an interest in the outcome | Read-only tools, data-only message role, injection flags, verifier, human review |
| Local models are not good enough | Poor mapping wastes assessor time and erodes trust | Evaluation suite, tiered hardware, model-agnostic interface, narrow context per control |
| ISM and framework churn | The ISM changes several times a year, and the Essential Eight is giving way to ASD Essentials | OSCAL import with change reports, per-engagement pinning |
| Brand and naming | ASD publishes IRAP brand and marketing guidelines | Neutral product name; check the guidelines before any marketing |
| Competitor moves | 6clicks already offers local AI for IRAP work | Focus on the assessor workflow, offline-first design and verifiable citations; consider partnering |

### Open questions

1. Will ASD IRAP accept, or want disclosed, AI assistance in an assessment? A conversation with ASD before launch would settle the biggest unknown.
2. Who is the first buyer: assessor firms, or cloud providers and agencies preparing for an IRAP?
3. For PROTECTED engagements, should the default be to install inside the assessed organisation's environment, and who supplies the GPU there?
4. Does the product need its own IRAP assessment before firms will use it, and at which phase?
5. Should the MVP include read-only collectors (Entra, Intune, AWS Config) run by the assessed organisation, or stay with handed-over documents only?
6. Settled: TypeScript on Bun (see the implementation plan). Still open: whether the file-parsing worker should later move to Rust for memory safety.
7. Which default model and hardware tier to certify first, once the evaluation suite has run?
8. Pricing: per assessor seat, per engagement, or per server?

## Success metrics

The headline metric is assessor hours from evidence received to a reviewed controls matrix, compared with the same firm's past engagements. All targets are proposals to confirm with pilot firms.

| Metric | How it is measured | Pilot target (proposal) |
|---|---|---|
| Hours to reviewed matrix | Firm's time records before and after | A clear reduction the pilot firm agrees is material |
| Proposals accepted without edits | Review decisions in the audit log | Tracked per guideline; rising release on release |
| Invalid citations shown to users | Harness logs | 0 |
| Assessor overrides from Effective to a worse outcome | Audit log | Falling over time; each one reviewed |
| Gaps found before fieldwork ends | RFIs raised in the first week versus total | Most gaps raised in the first week |
| ASD QA outcome on reports made with the tool | Firm's QA results | No report rated not at standard because of tool output |
| Egress or data-handling incidents | Firm incident records | 0 |
| Adoption | Engagements run and repeat use per firm | Pilot firms use it on their next engagement |

## Sources

Pages opened for this report, as of December 2026.

**ASD and IRAP**

- [IRAP overview, cyber.gov.au](https://www.cyber.gov.au/irap)
- [IRAP Policy and Procedures 2026](https://www.cyber.gov.au/sites/default/files/2026-05/IRAP%20Policy%20%26%20Procedures%202026.pdf)
- [IRAP Common Assessment Framework](https://cyber.gov.au/sites/default/files/2025-04/IRAP%20common%20assessment%20framework.pdf)
- [ISM: using the cyber security framework (December 2026)](https://www.cyber.gov.au/ism/latest/using-the-cyber-security-framework)
- [ISM OSCAL repository](https://www.github.com/AustralianCyberSecurityCentre/ism-oscal)
- [ISM OSCAL Essential Eight ML1 resolved catalogue, v2026.06.18](https://www.cyber.gov.au/ism/oscal/v2026.06.18/artifacts/ISM_E8_ML1-baseline-resolved-profile_catalog.json)
- [ISM December 2025 changes](https://www.cyber.gov.au/sites/default/files/2025-12/ISM%20December%202025%20changes%20%28December%202025%29.pdf)
- [Transitioning from the Essential Eight to ASD Essentials](https://www.cyber.gov.au/essentials/publication/transitioning-from-the-essential-eight)

**AI guidance and policy**

- [AI data security (ASD and partners, May 2025)](https://www.cyber.gov.au/resources-business-and-government/governance-and-user-education/artificial-intelligence/ai-data-security)
- [Opportunities for AI in cyber defence (ASD, May 2026)](https://www.cyber.gov.au/business-government/secure-design/artificial-intelligence/opportunities-for-ai-in-cyber-defence)
- [AI and ML supply chain risks and mitigations (ASD, October 2025)](https://www.cyber.gov.au/sites/default/files/2025-10/AI%20and%20ML%20Supply%20Chain%20Risks%20and%20Mitigations.pdf)
- [DTA guidance on public generative AI tools (October 2025)](https://www.dta.gov.au/media-releases/dta-releases-new-guidance-australian-government-use-public-generative-ai-tools)
- [DTA: updated AI policy, impact assessment tool and procurement guidance (December 2025)](https://www.dta.gov.au/media-releases/ai-policy-overhauled-new-impact-assessment-tool-and-procurement-guidance)

**Market and models**

- [6clicks: IRAP-ready GRC platform](https://www.6clicks.com/resources/blog/irap-ready-grc-platform-asd-common-assessment-framework)
- [OakAttest](https://jusso-dev.github.io/OakAttest/)
- [Red Hat: running Claude Code locally with vLLM (July 2026)](https://developers.redhat.com/articles/2026/07/15/run-claude-code-locally-vllm-and-openshift-ai)
- [Hugging Face: open-weight models to run locally (May 2026)](https://huggingface.co/blog/daya-shankar/open-source-llm-models-to-run-locally)
- [Kingy AI: open-weight model shortlist (2026)](https://kingy.ai/news/best-open-weight-ai-models-in-2026-glm-5-2-vs-deepseek-v4-vs-kimi-k2-6-vs-qwen-vs-mistral/)

Referenced but not opened: the cloud assessment and authorisation guidance, [IRAP Assessment Report Template V1.0 2025](https://www.cyber.gov.au/sites/default/files/2025-02/IRAP-Assessment-Report-Template-V1.0_2025.docx) and [Cloud Security Assessment Report Template](https://cyber.gov.au/sites/default/files/2023-03/Cloud-Security-Assessment-Report-Template-06-July-2022.docx). The report template's exact sections should be checked before building FR-33.
