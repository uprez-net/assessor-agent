**PROTECTED**

# IRAP assessment report: draft sections

> DRAFT built by aa at 2026-12-17T03:04:05Z for engagement <engagement> from assessor decisions only. No section is approved yet: the assessor reviews, edits and approves each one before it goes into ASD's IRAP Assessment Report Template V1.0 (2025). Section numbers are the template's.

## Front matter: document details

_Draft: not yet approved by the assessor._

| Detail | Value |
| --- | --- |
| ISM version | 2000.01 |
| Control classification | OS |
| Template version | IRAP Assessment Report Template V1.0 (2025) |
| Engagement | <engagement> |
| Draft built | 2026-12-17T03:04:05Z |

## 3 Executive summary

_Draft: not yet approved by the assessor._

The assessment covered the OS baseline of the ISM, release 2000.01: 4 controls in scope, 3 with an assessor decision.

| Outcome | Controls |
| --- | --- |
| Effective | 1 |
| Not implemented | 1 |
| No visibility | 1 |

_For the assessor: describe the system's purpose, users, hosting and the data it holds (sections 4 and 5)._

## 3.1 and 7.1 Strengths

_Draft: not yet approved by the assessor._

| Control | Outcome | Evidence quality | Justification |
| --- | --- | --- | --- |
| ISM-9001 | Effective | Good | Canaryp6t1matrix: the model's justification for ISM-9001. |

## 3.1 and 7.1 Weaknesses

_Draft: not yet approved by the assessor._

| Control | Outcome | Justification |
| --- | --- | --- |
| ISM-9002 | Not implemented | Canaryp6t1matrix: patches lag the policy by months. |

_For the assessor: describe the impact of each weakness. Assessors do not rate risk._

## 6.1 Assessment methodology

_Draft: not yet approved by the assessor._

_For the assessor: state the assessment's degree (Basic, Focused or Comprehensive), or give it with aa export --degree._

_For the assessor: describe the methodology, the assessment team and the site visits._

## 6.2 Sampling and evidence collection

_Draft: not yet approved by the assessor._

| Evidence name | Evidence type | Evidence description |
| --- | --- | --- |
| Synthetic Patching Policy | Policy | POL-007; version 3.1; approved 2026-11-02; marking OS; file policies/Canaryp6t1matrix-patching.pdf; SHA-256 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| exports/firewall.xlsx | Document | marking P; SHA-256 bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb |

_For the assessor: describe how evidence was sampled and collected._

## 6.3 Assessment boundary and exclusions

_Draft: not yet approved by the assessor._

The assessor placed 1 control of the baseline out of scope:

| Control | Reason |
| --- | --- |
| ISM-9008 | Synthetic: no wireless network \| in the boundary. |

_For the assessor: describe the system's components, interfaces and what lies outside it._

## 6.3 Limitations

_Draft: not yet approved by the assessor._

| Control | Outcome | Justification |
| --- | --- | --- |
| ISM-9007 | No visibility | Canaryp6t1matrix: the export is not the production firewall. |

Not covered, for want of an assessor decision when this draft was built: 1 control in scope (ISM-9003).

## 7.8 Control overview

_Draft: not yet approved by the assessor._

### Alternate security controls

None.

### Controls not implemented due to business decision

None.

### Controls requiring remediation

| Control number(s) | Description | Recommended remediation | Expected remediation date |
| --- | --- | --- | --- |
| ISM-9002 | Synthetic control: the synthetic security officer reports each quarter. | Canaryp6t1matrix: patch within the policy's two weeks. | 2027-03-31 |

### Controls with no visibility

| Control number(s) | Description | Recommended remediation |
| --- | --- | --- |
| ISM-9007 | Synthetic control: synthetic macros are disabled. | Export the production firewall's rules. |

## 8.1 Assessment of ISM guidelines

_Draft: not yet approved by the assessor._

### Guidelines for Synthetic Governance

| Control | Outcome | Implementation | Responsibility | Assessment method | Justification |
| --- | --- | --- | --- | --- | --- |
| ISM-9001 | Effective | Canaryp6t1matrix: MFA on every remote login, enforced by the identity provider. | Shared (Synthetic Cloud) | Examine, Test | Canaryp6t1matrix: the model's justification for ISM-9001. |
| ISM-9002 | Not implemented |  | Organisation | Interview | Canaryp6t1matrix: patches lag the policy by months. |

### Guidelines for Synthetic Hardening

| Control | Outcome | Implementation | Responsibility | Assessment method | Justification |
| --- | --- | --- | --- | --- | --- |
| ISM-9007 | No visibility |  | Provider (Synthetic Cloud) |  | Canaryp6t1matrix: the export is not the production firewall. |

**PROTECTED**
