import type { CallValues } from "#src/connectors/calls.ts";
import { found, textAt } from "#src/connectors/cloud/fields.ts";
import { token } from "#src/connectors/cloud/paging.ts";
import type { CloudRead, Listing, Parent, ReadAt } from "#src/connectors/cloud/types.ts";
import type { VercelCall } from "#src/connectors/vercel/table.ts";

const LIMIT = "100";
const team = ({ scope }: ReadAt): CallValues => ({ teamId: scope.teamId });
/** The one project picked, when it is not every project of the team. */
const project = ({ scope }: ReadAt, name: "projectId" | "projectIds"): CallValues =>
  scope.projectId === undefined ? {} : { [name]: scope.projectId };
const paged = (at: ReadAt): CallValues => ({ ...team(at), limit: LIMIT });
const between = ({ from, to }: ReadAt): CallValues => ({
  since: String(from.epochMilliseconds),
  until: String(to.epochMilliseconds),
});
/** The same range as ISO times, which the activity log takes. */
const betweenIso = ({ from, to }: ReadAt): CallValues => ({
  since: from.toString(),
  until: to.toString(),
});
const older = token("pagination.next", "until");
/** The plans that do not have access groups, which are a feature of Vercel's Enterprise plan. */
const WITHOUT_ACCESS_GROUPS = new Set(["hobby", "pro"]);
/** Hours back that runtime logs are asked for, as Vercel keeps them on each plan, longest first. */
const RUNTIME_LOG_HOURS = [30 * 24, 3 * 24, 24, 1];

/** The next page of runtime logs, while Vercel says it has more. */
const laterLogs = (reply: unknown): CallValues | undefined => {
  const cursor = textAt(reply, "pagination.nextCursor");
  return found(reply, "pagination.hasMore")[0] === true && cursor !== undefined
    ? { cursor }
    : undefined;
};
/** What a runtime-log query is about: the team, or the one project picked, and the time range. */
const logQuery = (at: ReadAt): CallValues => ({
  teamId: at.scope.teamId,
  scope: {
    ownerId: at.scope.teamId,
    ...(at.scope.projectId !== undefined && { projectIds: [at.scope.projectId] }),
  },
  timeRange: { start: at.from.toString(), end: at.to.toString() },
  limit: 100,
});

/**
 * The activity log gives no page token: the next page is what came up to the oldest event's own
 * millisecond, since others may share it. The engine drops those seen before, by their id.
 */
const olderEvents = (_: unknown, items: readonly unknown[]): CallValues | undefined => {
  if (items.length < Number(LIMIT)) return undefined;
  const oldest = Number(textAt(items.at(-1), "createdAt"));
  if (!Number.isSafeInteger(oldest)) return undefined;
  return { until: Temporal.Instant.fromEpochMilliseconds(oldest + 1).toString() };
};

/** The projects of a team, or the one that was picked. */
export const VERCEL_PROJECTS = {
  call: "projects",
  values: paged,
  list: "projects",
  keep: (item, { scope }) =>
    scope.projectId === undefined || textAt(item, "id") === scope.projectId,
  next: older,
} satisfies Listing<VercelCall>;
/** Each project that was picked, asked about in turn. */
const EACH_PROJECT: Parent<VercelCall> = {
  ...VERCEL_PROJECTS,
  as: (item) => ({ projectId: textAt(item, "id") }),
  label: "project=name",
};

/** What can be collected from Vercel. The values of environment variables are never kept. */
export const VERCEL_READS: readonly CloudRead<VercelCall>[] = [
  {
    path: "identity/members.txt",
    title: "Team members and their roles",
    category: "identity",
    call: "members",
    values: paged,
    list: "members",
    next: older,
    fields: [
      "name",
      "email",
      "username",
      "role",
      "team roles=teamRoles",
      "confirmed",
      "projects",
      "joined through=joinedFrom.origin",
      "added=createdAt@ms",
    ],
  },
  {
    path: "identity/invitations.txt",
    title: "Invitations not yet accepted",
    category: "identity",
    call: "members",
    values: paged,
    list: "emailInviteCodes",
    fields: ["email", "role", "expired", "sent=createdAt@ms"],
  },
  {
    path: "identity/access-groups.txt",
    title: "Access groups",
    category: "identity",
    call: "accessGroups",
    values: paged,
    list: "accessGroups",
    next: token("pagination.next", "next"),
    notOffered: ({ scope }) =>
      scope.plan !== undefined && WITHOUT_ACCESS_GROUPS.has(scope.plan)
        ? `Access groups are a feature of Vercel's Enterprise plan; this team is on ${scope.plan}.`
        : undefined,
    fields: [
      "name",
      "team roles=teamRoles",
      "team permissions=teamPermissions",
      "members=membersCount",
      "projects=projectsCount",
      "from directory sync=isDsyncManaged",
    ],
  },
  {
    path: "logging/activity.txt",
    title: "Activity log",
    category: "logging",
    ranged: true,
    call: "events",
    values: (at) => ({ ...paged(at), ...betweenIso(at), ...project(at, "projectIds") }),
    list: "events",
    id: "id",
    next: olderEvents,
    fields: [
      "time=createdAt@ms",
      "event=type",
      "by=user.username",
      "email=user.email",
      "principal=principal.name",
      "principal type=principal.type",
      "text",
      "id",
    ],
  },
  {
    path: "logging/runtime-logs.txt",
    title: "Runtime logs of the applications",
    category: "logging",
    ranged: true,
    keptHours: RUNTIME_LOG_HOURS,
    ownSwitch: "runtimeLogs",
    note: "Vercel keeps runtime logs for 1 hour on Hobby, 1 day on Pro, 3 days on Enterprise and 30 days with Observability Plus; they are asked for from 30 days back, then 3 days, 1 day or 1 hour while Vercel refuses the range, and the range above is the one it took. Messages are as the application wrote them, with values that look like secrets masked. No address or browser of a visitor is asked for.",
    empty: "Vercel kept no runtime log lines for this time range.",
    call: "runtimeLogs",
    values: logQuery,
    list: "events",
    next: laterLogs,
    fields: [
      "time=timestamp@ms",
      "project=projectId",
      "deployment=deploymentId",
      "environment",
      "source",
      "level",
      "method=requestMethod",
      "path=requestPath",
      "message",
    ],
  },
  {
    path: "logging/drains.txt",
    title: "Drains that send logs elsewhere (settings, not log lines)",
    category: "logging",
    empty: "No drains are set up.",
    call: "drains",
    values: (at) => ({ ...team(at), ...project(at, "projectId") }),
    list: "drains",
    fields: [
      "name",
      "status",
      "sends=schemas@names",
      "to=delivery.endpoint@host",
      "kind=delivery.type",
      "projects=projectIds",
      "made=createdAt@ms",
      "turned off=disabledAt@ms",
    ],
  },
  {
    path: "network/firewall.txt",
    title: "Firewall settings of each project",
    category: "network",
    each: [EACH_PROJECT],
    call: "firewall",
    values: team,
    fields: [
      "on=firewallEnabled",
      "bot protection=botIdEnabled",
      "managed rules=managedRules",
      "OWASP rules=crs",
      "own rules=rules.name",
      "own rules on=rules.active",
      "own rules do=rules.action.mitigate.action",
      "address rules=ips",
      "changed=updatedAt",
    ],
  },
  {
    path: "network/domains.txt",
    title: "Domains",
    category: "network",
    call: "domains",
    values: paged,
    list: "domains",
    next: older,
    fields: [
      "name",
      "verified",
      "service=serviceType",
      "nameservers",
      "expires=expiresAt@ms",
      "renews itself=renew",
    ],
  },
  {
    path: "network/webhooks.txt",
    title: "Webhooks, by host",
    category: "network",
    call: "webhooks",
    values: (at) => ({ ...team(at), ...project(at, "projectId") }),
    list: "",
    fields: ["to=url@host", "events", "projects=projectIds", "made=createdAt@ms"],
  },
  {
    path: "compute/deployments.txt",
    title: "Deployments",
    category: "compute",
    ranged: true,
    call: "deployments",
    values: (at) => ({ ...paged(at), ...between(at), ...project(at, "projectId") }),
    list: "deployments",
    next: older,
    fields: [
      "time=createdAt@ms",
      "project=name",
      "target",
      "state=readyState",
      "by=creator.username",
      "source",
      "branch=gitSource.ref",
      "commit=gitSource.sha",
      "address=url",
    ],
  },
  {
    path: "configuration/team.txt",
    title: "Team settings",
    category: "configuration",
    call: "team",
    values: team,
    fields: [
      "name",
      "slug",
      "plan=billing.plan",
      "single sign-on required=saml.enforced",
      "single sign-on=saml.connection.state",
      "directory sync=saml.directory.state",
      "sensitive variables=sensitiveEnvironmentVariablePolicy",
      "verified commits required=requireVerifiedCommits",
      "addresses hidden=hideIpAddresses",
      "addresses hidden in drains=hideIpAddressesInLogDrains",
      "default protection=defaultDeploymentProtection",
      "deployment policy=deploymentPolicy",
      "email domain=emailDomain",
    ],
  },
  {
    path: "configuration/projects.txt",
    title: "Projects and how each is protected",
    category: "configuration",
    ...VERCEL_PROJECTS,
    fields: [
      "name",
      "framework",
      "node version=nodeVersion",
      "repository host=link.type",
      "repository owner=link.org",
      "repository=link.repo",
      "production branch=link.productionBranch",
      "sign-in protects=ssoProtection.deploymentType",
      "password protects=passwordProtection.deploymentType",
      "trusted addresses protect=trustedIps.deploymentType",
      "trusted addresses=trustedIps.addresses",
      "unprotected paths=optionsAllowlist.paths",
      "fork protection=gitForkProtection",
      "directory listing=directoryListing",
      "source visible to support=customerSupportCodeVisibility",
      "attack mode=security.attackModeEnabled",
      "firewall=security.firewallEnabled",
      "OIDC=oidcTokenConfig.enabled",
      "changed=updatedAt@ms",
    ],
  },
  {
    path: "configuration/environment-variables.txt",
    title: "Names of environment variables, never their values",
    category: "configuration",
    each: [EACH_PROJECT],
    call: "variables",
    values: team,
    list: "envs",
    fields: [
      "name=key",
      "kind=type",
      "for=target",
      "branch=gitBranch",
      "made=createdAt@ms",
      "changed=updatedAt@ms",
    ],
  },
];

/** The id of every team a key was made for; undefined when it reaches the whole account. */
export function teamsOfKey(reply: unknown): readonly string[] | undefined {
  const scopes = found(reply, "token.scopes");
  const teams = scopes.map((scope) => textAt(scope, "teamId"));
  const limited = teams.length > 0 && teams.every((id) => id !== undefined);
  return limited ? (teams as string[]) : undefined;
}
