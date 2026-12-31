# 0016: Vercel runtime logs, on their own switch

- **Status:** accepted. The product owner asked for the fix of #318 on 31 December 2026; the defaults below are the ones chosen for it, and can be changed in a later decision.
- **Amends:** decision 0015, "Left out of the first version", for Vercel runtime logs only
- **Issues:** #318; live checks in #316
- **Security gate:** yes. It changes what a connector collects (Amendment A8, threat model T12 and T13).

## Context

An assessor who turned on **Logs** for a Vercel import got the team's activity log and the settings of its log drains, and no line of what the applications did. Decision 0015 had left Vercel runtime logs out on purpose: they hold the most personal data and the least about controls. The form still called the category "Logs", so an empty drains document read like "this team has no logs". Assessors do need runtime logs for some controls: that errors and failed sign-ins are logged, and that the logs are kept.

## Options weighed

1. **Keep them out, and only say so better.** No new personal data, but the evidence still has to come as screenshots. Rejected: the product owner asked for the fix.
2. **The live stream** (`GET /v1/projects/{projectId}/deployments/{deploymentId}/runtime-logs`). It looks back 10 seconds and streams for up to five minutes, one deployment at a time. It cannot cover a time range. Rejected.
3. **The bounded query** (`POST /v1/observability/events` with `event: "vercel.log"` and a time range), which Vercel's documentation names for historical runtime logs and Vercel's own command line uses. One JSON page at a time with a cursor, for the team or chosen projects. Chosen.

## Decision

**Off until the assessor turns it on.** Runtime logs are not under the **Logs and log settings** switch. They have a switch of their own in the import form, off every time the form opens, with the hint that they can hold personal data. Every other read keeps its category's switch.

**What is asked for.** Only these fields, fixed in the call table: project, deployment, environment, source, level, request method, request path and message, with each line's time. Nothing else is selected, so the visitor's address, country, browser, request id, trace ids and attributes are never sent back. The team setting that hides addresses (`hideIpAddresses`) is recorded in `configuration/team.txt` as before; `aa` does not rely on it.

**What is stored.** One document, `logging/runtime-logs.txt`, a line for each log entry, newest first, cut off at 5,000 lines as other logs are. Messages are as the application wrote them, so they go through the same masking as any collected text before anything is stored, and the record counts what was masked. Masking is by pattern (decision 0015, accepted risk), so a message must be treated as if it may hold personal data or a secret that has no known shape. It is encrypted at rest like all evidence.

**How far back.** Vercel keeps runtime logs for 1 hour on Hobby, 1 day on Pro, 3 days on Enterprise and 30 days with Observability Plus, and the API does not say which applies. The query never starts more than 30 days back, whatever range was chosen. Vercel refuses a range that starts before the logs it kept (400), so the query is asked again from 3 days, 1 day and 1 hour back until Vercel takes one, and the document's head gives the range it took and names the plan limits, so a short document is not read as a quiet system. A refusal after lines came is not asked again. If Vercel refuses even the last hour, the document is left out as `unreadable`, with the reason in the collection record. Stepping down was chosen over a table of plans because Observability Plus, which keeps 30 days, cannot be told from the team's plan. The team's plan is in `configuration/team.txt`.

**Refusals.** A plan without runtime logs (402) or a key that may not read them (403) leaves the document out as `no_access`, and the import goes on. The collection record says why each document was left out, in `aa`'s own words with the provider's status, never what the provider sent.

**The call.** The query is not in Vercel's published OpenAPI description; its shape is taken from Vercel's documentation and from what Vercel's command line sends (`x-vercel-observability-query-reason` header, `scope`, `timeRange`, `select`, `order`, `limit`, `cursor`; the reply's `events` and `pagination`). Like the other connectors it has been tested on made-up replies only. #316 adds a live check.

**The form says what it reads.** The category is now **Logs and log settings**, the drains document says that it is settings and not log lines, an empty one says that no drains are set up, and the line on what is not read is shown in the form as well as in the collection record.

**Found on the first live import (v0.9.1).** Two other Vercel documents were left out on a team that was not on Enterprise. The activity log is now asked for by ISO times (`since`, `until`), as Vercel's command line asks for it, instead of milliseconds. Access groups are a feature of Vercel's Enterprise plan, so on a Hobby or Pro team the document says that and nothing is asked, instead of being left out as `no_access`; the plan comes from the team (`billing.plan`) and is never sent.

**Still left out.** Build logs, and the logs of CloudWatch log groups and Azure log workspaces.

## Consequences

- Threat model section 5.13 says what runtime logs add.
- The guide's table of what each category brings names the new switch.
- A later decision can add build logs (`GET /v3/deployments/{id}/events`) the same way.
