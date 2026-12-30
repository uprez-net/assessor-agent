# 0015: Connectors that collect evidence from GitHub, Vercel, AWS, Google Cloud and Azure

- **Status:** proposed. The product owner decided on 30 December 2026 that connectors may be used for every classification, that sign-in is by pasted read-only key, that Vercel tokens are accepted, and the order below. This text, and the threat model with it, takes effect when the product owner approves the pull request that adds it. No connector code merges before that.
- **Amends:** P1, the guardrail on network access and PRD SR-1, through BUILD-SPEC Amendment A8
- **Issues:** #303; browser sign-in is left for #305

## Context

Evidence reaches an engagement only as files the client hands over. For a cloud system that means screenshots and hand-made exports, which are slow to get, soon out of date and hard to trace to their source. The product owner asked that `aa` can collect it from the assessed system itself: documents from a private repository, and infrastructure, application, data store, identity and configuration evidence from cloud providers. P1 and SR-1 allow no such request.

## Options weighed

1. **Direct, read-only calls to each provider's API.** Traceable to an account, a query and a time, and needs no other program. Chosen.
2. **A script the client runs in their own cloud shell,** whose output is added as files. Needs no key and no network here, and suits systems whose data may not cross the internet to this computer. It works today with any file the client hands over. A ready-made script for each provider is left for later.
3. **The `aws`, `gcloud`, `az` or `gh` programs already installed.** Runs outside programs with whatever access that person has, often far more than reading. Rejected.
4. **The providers' own SDKs.** Many dependencies, each able to reach hosts and read credential files of its own accord. Rejected: plain https requests, to hosts named in the code.

## Decision

**Off until turned on.** An engagement has no connector until the assessor connects one, after a consent screen that names the provider, the hosts, what is read and what the key can do. Connecting, collecting and disconnecting are each audited. An engagement with no connector makes no connector request.

**Every classification.** Connectors may be used from NC to TS. `aa` cannot know whether this computer, its network and the provider are authorised for the data, so for OS, P, S and TS the consent asks the assessor to confirm that they are, and records that they did. What is collected is evidence like any other: only an NC engagement may send it to a hosted model (Amendment A1).

**Only a person starts a collection.** Never the model, never a schedule, never opening a screen. The assessor picks the scope, the time range and the categories, sees what will be collected, then starts it. It can be stopped.

**What is contacted.** `packages/llm` is still the only package with network code. Each connector has a fixed table of hosts and of the calls it may make, by method and path; anything else is refused before it is sent. Each table is reviewed in that connector's own pull request:

| Connector | Hosts |
|---|---|
| GitHub | `api.github.com` |
| Vercel | `api.vercel.com` |
| AWS | the named services' regional hosts under `amazonaws.com`, for Regions the assessor picks from a built-in list |
| Google Cloud | Google's token host and the named services' hosts under `googleapis.com` |
| Azure | Microsoft's sign-in host, Azure Resource Manager and the Log Analytics query host, in the public cloud |

Requests are https with checked certificates, whatever the environment says. A redirect is refused unless the table names its target, and then the key is not sent to it. Replies are cut off by size and silence, and paging and retries are bounded. A few reads are made with POST, such as log queries; the table names each one.

**What is sent.** The key, the identifiers of what to read, the time range and a fixed user agent. Never the engagement's name, its evidence, a question or anything a model wrote. The provider, and the client in their own audit log, can see that the account was read, when, and from which network address.

**Keys.**

- Pasted into a masked field, or read from an environment variable named by the assessor. Kept in the OS keychain, one entry for each engagement and connector, through `packages/crypto`. Never in a config file, a log, the audit log, a crash report or a prompt. With no keychain, only the environment variable is offered.
- Removed when the connector is disconnected or the engagement is destroyed. The app reminds the assessor to revoke the key at the provider as well: removing it here does not.
- Checked before use where the provider allows it, and refused if it is known to reach further than it must. Where that cannot be told, the app says so.
- **Vercel tokens cannot be read-only.** A full-account token is refused. For a token limited to a team or project the app says plainly that it could write, makes only the listed reads, and suggests one made by a member with a Viewer role.

**What is stored.**

- Bytes go from memory into the normal ingest: hashed, sealed, parsed in the sandbox, screened, chunked and indexed. Nothing is written to disk in clear, temp files included.
- Values that look like secrets are masked before anything is stored. The record says how many. The hash is of what is stored, and the source's own identifier (a commit and blob id, a log event id) is kept so the original can be found again.
- Values a provider returns and an assessment does not need, such as the values of environment variables, are dropped as the reply is read.
- Every collection adds a record as evidence of its own: connector, account, scope, query, time range, counts, what was refused or cut short, and what was masked. A collection that is cut short says so and is never presented as complete.

**GitHub collects documents, not the codebase.** README, SECURITY, architecture, decision records, runbooks and policies, from a list the assessor can change, and one **repository security profile** made by rules from the code and settings. Each statement in the profile carries the exact excerpt with its file, lines and commit. Other source is read in memory for the profile and is not stored. The model does not write the profile, because its own words cannot be evidence for its own proposals (P4, P5).

**No dependency is added.** `packages/crypto` gains request signing where a provider needs it: HMAC-SHA256 for AWS, and RS256 for a Google service account.

**Order.** GitHub, Vercel, AWS, Google Cloud, Azure, each in its own pull requests with tests on recorded synthetic replies only.

## Accepted risk

- **Classified data crosses the network to this computer.** It travels under TLS from the provider, not through anyone else's service, but `aa` cannot tell whether that is allowed. The assessor confirms it, and the confirmation is audited. Option 2 is the way round it.
- **A key on this computer opens the client's system until it is revoked.** The keychain protects it as it protects the engagement's key, so the same limit holds: a program already running as that user can read it.
- **A Vercel token could write.** `aa` never makes a write call, but someone who stole the token could.
- **The client's log shows the assessor's network address and times.** For an audit trail that is a benefit; it also shows that an assessment is under way.
- **Masking is by pattern.** It misses secrets with no known shape, so a collected file must be handled as if it holds one. Everything is encrypted at rest either way.
- **What was not collected is not known to be missing.** Providers keep some logs only for hours or days. The collection record gives the range asked for and the range returned.

## Consequences

- P1 still holds for everyone who connects nothing: `aa` works with no internet, and an egress test runs with connectors off and expects no connector request.
- `packages/ingest` gains a source that takes bytes from memory, beside the folder walk.
- Citations of collected evidence name their source: repository, commit and lines, or account, log and time.
- The threat model gains T11 to T13 and section 5.13. The security notes say what an assessor must do before connecting one.
