# Connectors: importing from a client's services

A connector reads evidence straight from a service the client uses, so nobody has to take screenshots or
send files around. There are five: **GitHub**, **Vercel**, **AWS**, **Google Cloud** and **Azure**. Use them
from the desktop app's **Evidence** screen or from the terminal app with `/import`. There is no single
command for it.

![Before the first import, the app asks you to confirm](images/import-github.webp)

## What to know first

> [!IMPORTANT]
> **Your network is involved.** The client's data travels over the internet to this computer. Get the
> client's written agreement, and make sure this computer and its network are authorised for the system's
> classification. `aa` asks you to confirm each time and records your answer.

- **They only read.** `aa` makes only the calls in a fixed list for each service, and none of them changes
  anything there.
- **They run only when you start one.** No model, schedule or screen can start an import.
- **Keys stay in your keychain**, or in an environment variable you name. A key is never written into the
  engagement, and a variable's value is never stored.
- **Secrets are masked.** Passwords and keys `aa` recognises in plain text are masked before anything is
  kept. A document that can't be masked is left out.
- **The client can see it.** Reads show up in the service's own logs.

> [!NOTE]
> An import shows what the service said at that moment. It is not proof that a control works, and its
> collection record lists what was not read.

## Importing from GitHub

Reads documents straight from a client's private or public repository, so nobody has to download and
send them. It takes documents (README, SECURITY, architecture, decision records, runbooks and
policies), and can make one **security profile of the code**. The code itself is not kept.

**Before you start:** get the client's written agreement, and make sure this computer and its network
are authorised for the engagement's classification. The app asks you to confirm that each time and
records your answer.

1. **Get a key.** On GitHub, open Settings, Developer settings, Personal access tokens, and make a
   fine-grained token. Choose only the repositories in scope, give **Contents** read-only access and
   set an expiry date. A classic token that can also change things is refused.
2. **Connect.** On **Evidence**, choose **GitHub** under **Import from**, agree, then paste the key. It
   is kept in this computer's keychain. You do this once for each engagement.
3. **Pick the repository** from the list, or type it as `owner/name`.
4. **Check the list of documents.** Each folder has a switch with the name of every file under it;
   switch off what you do not need, and type the path of any other document you want. Source code,
   settings files and archives are refused there.
5. **Keep or switch off the security profile of the code.** It reads up to 200 files of code and
   settings, and quotes the lines that show how the system signs people in, encrypts, logs, is built
   and is run, each with its file and line number. Fixed rules make it, not the model. A quoted line
   shows what is in the code, not that a control works.
6. Choose **Import**. One import takes up to 200 documents.

**You should see** "Imported from GitHub" with the commit, and the documents in the evidence library
with a collection record that says what was asked for and what was left out. Importing again later
takes only what has changed.

**If not:**

- **The key did not work.** It may be expired, or not cover that repository. The app offers to connect
  again with a new one.
- **A document is marked `holds_secret`.** It is a Word, PDF or similar file with a password or key in
  it, so it was left out. Ask the client for a clean copy. In plain text files the secret is masked
  instead, and the result says how many were.
- **A document is marked `not_checked` or `in_git_lfs`.** Not all of its text could be read, such as a
  scan, or the repository holds only a pointer to it. Ask for the file, look at it yourself, then add
  it as a file.
- **The import did not finish.** What was read is kept and marked partial under **Needs a look**.
  Import again for the rest, or keep it as it is under **Connections**.

When you finish the assessment, choose **Connections**, then **Disconnect GitHub**, and ask the client
to revoke the key: removing it from this computer does not.

## Importing from a cloud provider

Reads settings and logs straight from the client's Vercel, AWS, Google Cloud or Azure account, so
nobody has to take screenshots. It only reads: nothing is changed there. Get the client's agreement
and check this computer and network first, as for GitHub.

1. **Get a key** made for this assessment, from the table below. Give it an expiry date if you can.
2. **Connect.** On **Evidence**, choose the provider under **Import from**, agree, then paste the key.
   It is kept in this computer's keychain. You do this once for each engagement.
3. **Pick what the import is about:** a team or project, a Region, or a subscription.
4. **Check what will be read.** There is a switch for each category, with the name of every document
   under it, and the form says what is not read. Vercel's runtime logs have a switch of their own,
   off until you turn it on, because they can hold personal data. Choose how far back the logs go:
   7 days, 30 days or 12 weeks. Then choose **Import**.

| Provider | Key to ask the client for | What you paste |
|---|---|---|
| Vercel | A token whose scope is the client's team, not the full account, made by a member with the **Viewer** role. Vercel has no read-only tokens | The token |
| AWS | An IAM user or role with only the policy **SecurityAudit**. A root user's key is refused | `ID:SECRET`, or `ID:SECRET:SESSION` for a temporary key |
| Google Cloud | A service account with only **Viewer**, **Security Reviewer** and **Private Logs Viewer** on the project | Its whole JSON key file |
| Azure | An app registration with only **Reader** and **Security Reader** on the subscription | `TENANT:CLIENT:SECRET` |

If a key may not read something, the import leaves that document out, says so in the collection record
and goes on. Two cases to know:

- **AWS Regions.** A key that may not list the account's Regions is shown all of them, marked "may not
  be switched on". Nothing can be read from one that is not.
- **Azure policy results.** If the collection record says the key had no access to
  `configuration/policy-results.txt`, ask the client for an export of Policy compliance instead of a
  wider role.

What each category brings:

| | Vercel | AWS | Google Cloud | Azure |
|---|---|---|---|---|
| **Who has access** | Members, invitations, access groups | Users, MFA, key age, policies, roles, password policy | Project roles, service accounts and their keys, custom roles | Role assignments, roles |
| **Logs and log settings** | Activity log, log drain settings; runtime logs on their own switch, from up to 30 days back | CloudTrail changes and sign-ins, trails, log groups | Admin and data access audit logs, times of application errors, log buckets, sinks | Activity log, where it is sent, log workspaces |
| **Network** | Firewall, domains, webhooks | Security groups, networks, flow logs | Firewall rules, networks, subnets | Security groups and rules, public addresses |
| **Data stores and backups** | None | S3 buckets, RDS, disks, KMS keys, secret names, backups | Storage buckets, Cloud SQL, disks, KMS keys | Storage accounts, SQL servers, key vaults |
| **Applications and machines** | Deployments | EC2, Lambda | Virtual machines, Cloud Run, Kubernetes | Virtual machines, web apps |
| **Settings and checks** | Team, projects, names of environment variables | Config, GuardDuty, Security Hub | Services switched on | Resources, policies, Defender for Cloud |

Each becomes one text document with a line for each item. Values of secrets, passwords and
environment variables are never kept, and an address that logs or webhooks go to is cut to its host.

**You should see** "Imported from" with the provider's name, and the documents in the evidence library
with a collection record that says what was asked for, what was left out and what was not read at all.
Settings that have not changed are not stored twice.

**If not:**

- **A document is marked `no_access`.** The key may not read it, or the client does not use that
  service. If it is in scope, ask for read access and import again.
- **A document is marked `rate_limited`.** The provider kept asking `aa` to slow down. Import again
  later; the other documents are already in.
- **A Region is missing from the AWS list.** Only Regions the account has switched on are offered.
- **The key is too long for the Windows keychain.** This can happen with a temporary AWS key. Put it
  in an environment variable and give the variable's name instead.
- **A document says "cut off here".** It holds the first 5,000 lines. For a log, choose fewer days.
- **AWS shows no changes to users or roles.** AWS logs those in N. Virginia (us-east-1): import that
  Region too, with only **Logs** on.
- **Azure shows no users or sign-ins.** Microsoft Entra ID is not read. Ask the client to export them.
- For a key that does not work, or an import that did not finish, see [GitHub](#importing-from-github).

When you finish, disconnect it under **Connections** and ask the client to revoke the key.

## Ending it

When the assessment is over, go to **Connections**, disconnect each service, and ask the client to revoke the
key. Disconnecting removes the key from this computer. It does not cancel it.

The evidence you imported stays in the engagement, encrypted like the rest.
