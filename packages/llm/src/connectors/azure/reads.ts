import { SKIP_TOKENS } from "#src/connectors/azure/table.ts";
import { textAt } from "#src/connectors/cloud/fields.ts";
import type { CloudRead, Listing, NextPage } from "#src/connectors/cloud/types.ts";

/**
 * Azure gives the next page as a whole address. Only its token is taken, and sent to the same call
 * as before; an address with no such token is not followed, and the document says it was cut off.
 */
export function nextPage(reply: unknown): NextPage {
  const link = textAt(reply, "nextLink");
  if (link === undefined) return undefined;
  const query = URL.parse(link)?.searchParams;
  const name = SKIP_TOKENS.find((candidate) => query?.has(candidate));
  const value = name === undefined ? null : query?.get(name);
  return name === undefined || !value ? "unreachable" : { [name]: value };
}

/** A listing of the subscription that was picked. */
export const of = (call: string, list = "value"): Listing => ({
  call,
  values: ({ scope }) => ({ subscription: scope.subscription }),
  list,
  next: nextPage,
});

/** What can be collected from one Azure subscription. Microsoft Entra ID itself is not read. */
export const AZURE_READS: readonly CloudRead[] = [
  {
    path: "identity/role-assignments.txt",
    title: "Who has which role",
    category: "identity",
    ...of("roleAssignments"),
    fields: [
      "principal=properties.principalId",
      "kind=properties.principalType",
      "role=properties.roleDefinitionId",
      "on=properties.scope",
      "only when=properties.condition",
      "made=properties.createdOn",
    ],
  },
  {
    path: "identity/roles.txt",
    title: "Names of the roles that can be given",
    category: "identity",
    ...of("roleDefinitions"),
    fields: ["id=name", "role=properties.roleName", "kind=properties.type"],
  },
  {
    path: "identity/custom-roles.txt",
    title: "Roles made for this organisation, and what each allows",
    category: "identity",
    ...of("customRoles"),
    fields: [
      "role=properties.roleName",
      "allows=properties.permissions",
      "on=properties.assignableScopes",
    ],
  },
  {
    path: "logging/activity.txt",
    title: "Activity log",
    category: "logging",
    ranged: true,
    ...of("activityLog"),
    values: ({ scope, from, to }) => ({
      subscription: scope.subscription,
      $filter: `eventTimestamp ge '${from}' and eventTimestamp le '${to}'`,
    }),
    fields: [
      "time=eventTimestamp",
      "event=operationName.value",
      "result=status.value",
      "by=caller",
      "from=httpRequest.clientIpAddress",
      "on=resourceId",
      "kind=category.value",
      "level",
      "id=eventDataId",
    ],
  },
  {
    path: "logging/diagnostic-settings.txt",
    title: "Where the activity log is sent",
    category: "logging",
    ...of("diagnosticSettings"),
    fields: [
      "setting=name",
      "workspace=properties.workspaceId",
      "storage=properties.storageAccountId",
      "event hub=properties.eventHubName",
      "logs=properties.logs",
    ],
  },
  {
    path: "logging/log-workspaces.txt",
    title: "Log Analytics workspaces and how long each is kept",
    category: "logging",
    ...of("logWorkspaces"),
    fields: [
      "workspace=name",
      "days kept=properties.retentionInDays",
      "public sending=properties.publicNetworkAccessForIngestion",
      "public reading=properties.publicNetworkAccessForQuery",
    ],
  },
  {
    path: "network/security-groups.txt",
    title: "Network security groups",
    category: "network",
    ...of("networkSecurityGroups"),
    fields: ["group=name", "location", "subnets=properties.subnets.id"],
  },
  {
    path: "network/security-rules.txt",
    title: "Rules of the network security groups",
    category: "network",
    ...of("networkSecurityGroups", "value.properties.securityRules"),
    fields: [
      "rule=id",
      "does=properties.access",
      "direction=properties.direction",
      "priority=properties.priority",
      "protocol=properties.protocol",
      "from=properties.sourceAddressPrefix",
      "from any of=properties.sourceAddressPrefixes",
      "to=properties.destinationAddressPrefix",
      "to any of=properties.destinationAddressPrefixes",
      "port=properties.destinationPortRange",
      "ports=properties.destinationPortRanges",
    ],
  },
  {
    path: "network/public-addresses.txt",
    title: "Public IP addresses",
    category: "network",
    ...of("publicAddresses"),
    fields: ["name", "address=properties.ipAddress", "used by=properties.ipConfiguration.id"],
  },
  {
    path: "data/storage-accounts.txt",
    title: "Storage accounts",
    category: "data",
    ...of("storageAccounts"),
    fields: [
      "account=name",
      "location",
      "public blobs allowed=properties.allowBlobPublicAccess",
      "public network=properties.publicNetworkAccess",
      "other networks=properties.networkAcls.defaultAction",
      "HTTPS only=properties.supportsHttpsTrafficOnly",
      "oldest TLS=properties.minimumTlsVersion",
      "shared keys allowed=properties.allowSharedKeyAccess",
      "encryption key from=properties.encryption.keySource",
    ],
  },
  {
    path: "data/sql-servers.txt",
    title: "SQL servers",
    category: "data",
    ...of("sqlServers"),
    fields: [
      "server=name",
      "location",
      "public network=properties.publicNetworkAccess",
      "oldest TLS=properties.minimalTlsVersion",
      "Entra sign-in only=properties.administrators.azureADOnlyAuthentication",
    ],
  },
  {
    path: "data/key-vaults.txt",
    title: "Key vaults, never what is in them",
    category: "data",
    ...of("keyVaults"),
    fields: [
      "vault=name",
      "location",
      "kept after deletion=properties.enableSoftDelete",
      "days kept=properties.softDeleteRetentionInDays",
      "purge protection=properties.enablePurgeProtection",
      "access by role=properties.enableRbacAuthorization",
      "public network=properties.publicNetworkAccess",
      "other networks=properties.networkAcls.defaultAction",
    ],
  },
  {
    path: "compute/virtual-machines.txt",
    title: "Virtual machines",
    category: "compute",
    ...of("virtualMachines"),
    fields: [
      "machine=name",
      "location",
      "system=properties.storageProfile.osDisk.osType",
      "image=properties.storageProfile.imageReference.offer",
      "edition=properties.storageProfile.imageReference.sku",
      "encrypted at the host=properties.securityProfile.encryptionAtHost",
      "secure boot=properties.securityProfile.uefiSettings.secureBootEnabled",
      "Linux passwords off=properties.osProfile.linuxConfiguration.disablePasswordAuthentication",
      "Linux patches=properties.osProfile.linuxConfiguration.patchSettings.patchMode",
      "Windows patches=properties.osProfile.windowsConfiguration.patchSettings.patchMode",
    ],
  },
  {
    path: "compute/web-apps.txt",
    title: "Web apps and functions, without their settings",
    category: "compute",
    ...of("webApps"),
    fields: [
      "app=name",
      "kind",
      "location",
      "state=properties.state",
      "HTTPS only=properties.httpsOnly",
      "public network=properties.publicNetworkAccess",
      "identity=identity.type",
      "names=properties.enabledHostNames",
    ],
  },
  {
    path: "configuration/resources.txt",
    title: "Every resource in the subscription",
    category: "configuration",
    ...of("resources"),
    fields: ["name", "kind=type", "location"],
  },
  {
    path: "configuration/policies.txt",
    title: "Policies that are assigned",
    category: "configuration",
    ...of("policyAssignments"),
    fields: [
      "policy=properties.displayName",
      "id=name",
      "on=properties.scope",
      "enforced=properties.enforcementMode",
      "definition=properties.policyDefinitionId",
    ],
  },
  {
    path: "configuration/policy-results.txt",
    title: "How many resources fail each assigned policy",
    category: "configuration",
    ...of("policySummary", "value.policyAssignments"),
    fields: [
      "policy=policyAssignmentId",
      "resources that fail=results.nonCompliantResources",
      "rules that fail=results.nonCompliantPolicies",
    ],
  },
  {
    path: "configuration/defender-plans.txt",
    title: "Defender for Cloud plans",
    category: "configuration",
    ...of("defenderPlans"),
    fields: ["plan=name", "tier=properties.pricingTier", "part=properties.subPlan"],
  },
  {
    path: "configuration/secure-score.txt",
    title: "Defender for Cloud secure score",
    category: "configuration",
    ...of("secureScores"),
    fields: [
      "score=properties.displayName",
      "now=properties.score.current",
      "most=properties.score.max",
    ],
  },
  {
    path: "configuration/defender-assessments.txt",
    title: "Defender for Cloud recommendations and whether each is met",
    category: "configuration",
    ...of("assessments"),
    fields: [
      "recommendation=properties.displayName",
      "result=properties.status.code",
      "why=properties.status.cause",
      "on=id",
    ],
  },
];
