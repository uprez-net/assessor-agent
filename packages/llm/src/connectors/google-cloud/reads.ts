import { textAt } from "#src/connectors/cloud/fields.ts";
import { token } from "#src/connectors/cloud/paging.ts";
import type { CloudRead, Listing, Parent, ReadAt } from "#src/connectors/cloud/types.ts";

const next = token("nextPageToken", "pageToken");
const project = ({ scope }: ReadAt) => ({ project: scope.project });
/** A listing of the project that was picked. */
const of = (call: string, list: string): Listing => ({ call, values: project, list, next });

/** The last part of a resource's full name: `projects/p/locations/l` gives `l`. */
const lastPart = (item: unknown) => textAt(item, "name")?.split("/").at(-1);

/** Entries of the project's logs that match `filter`, newest first. */
const entries = (filter: (project: string) => string): Listing => ({
  call: "entries.list",
  values: ({ scope, from, to }) => ({
    resourceNames: [`projects/${scope.project}`],
    filter: `timestamp>="${from}" AND timestamp<"${to}" AND ${filter(scope.project ?? "")}`,
    orderBy: "timestamp desc",
    pageSize: 1000,
  }),
  list: "entries",
  next,
});
const audit = (log: "activity" | "data_access") =>
  entries((id) => `logName="projects/${id}/logs/cloudaudit.googleapis.com%2F${log}"`);
const AUDIT_FIELDS = [
  "time=timestamp",
  "event=protoPayload.methodName",
  "service=protoPayload.serviceName",
  "by=protoPayload.authenticationInfo.principalEmail",
  "from=protoPayload.requestMetadata.callerIp",
  "on=protoPayload.resourceName",
  "error=protoPayload.status.message",
  "id=insertId",
];

const EACH_ACCOUNT: Parent = {
  ...of("serviceAccounts.list", "accounts"),
  as: (item) => ({ project: textAt(item, "projectId"), account: textAt(item, "email") }),
  label: "service account=email",
};
/** Each place a service runs in; Google takes no "every place" for these. */
const eachLocation = (call: string): Parent => ({
  ...of(call, "locations"),
  as: (item) => ({ project: textAt(item, "name")?.split("/")[1], location: lastPart(item) }),
  label: "location=locationId",
});
const EACH_KEY_RING: Parent = {
  call: "keyRings.list",
  list: "keyRings",
  next,
  as: (item) => ({ keyRing: lastPart(item) }),
  label: "key ring=name",
};

/** What can be collected from one Google Cloud project. */
export const GOOGLE_READS: readonly CloudRead[] = [
  {
    path: "identity/access-policy.txt",
    title: "Who has which role on the project",
    category: "identity",
    call: "projects.getIamPolicy",
    values: (at) => ({ ...project(at), options: { requestedPolicyVersion: 3 } }),
    list: "bindings",
    fields: ["role", "members", "only when=condition.expression"],
  },
  {
    path: "identity/service-accounts.txt",
    title: "Service accounts",
    category: "identity",
    ...of("serviceAccounts.list", "accounts"),
    fields: ["account=email", "name=displayName", "disabled", "description"],
  },
  {
    path: "identity/service-account-keys.txt",
    title: "Keys that people made for each service account",
    category: "identity",
    each: [EACH_ACCOUNT],
    call: "serviceAccounts.keys.list",
    list: "keys",
    fields: ["made=validAfterTime", "ends=validBeforeTime", "origin=keyOrigin", "disabled"],
  },
  {
    path: "identity/custom-roles.txt",
    title: "Roles made for this project",
    category: "identity",
    ...of("roles.list", "roles"),
    fields: ["role=name", "title", "stage", "permissions=includedPermissions"],
  },
  {
    path: "logging/admin-activity.txt",
    title: "Admin activity audit log",
    category: "logging",
    ranged: true,
    ...audit("activity"),
    fields: AUDIT_FIELDS,
  },
  {
    path: "logging/data-access.txt",
    title: "Data access audit log, for data stores",
    category: "logging",
    ranged: true,
    ...audit("data_access"),
    fields: AUDIT_FIELDS,
  },
  {
    path: "logging/application-errors.txt",
    title: "When applications logged an error, without the messages",
    category: "logging",
    ranged: true,
    ...entries(() => 'severity>=ERROR AND NOT logName:"cloudaudit.googleapis.com"'),
    fields: ["time=timestamp", "severity", "log=logName", "kind=resource.type", "id=insertId"],
  },
  {
    path: "logging/log-buckets.txt",
    title: "Log buckets and how long each is kept",
    category: "logging",
    ...of("logBuckets.list", "buckets"),
    fields: ["bucket=name", "days kept=retentionDays", "locked", "KMS key=cmekSettings.kmsKeyName"],
  },
  {
    path: "logging/sinks.txt",
    title: "Where logs are sent",
    category: "logging",
    ...of("sinks.list", "sinks"),
    fields: ["sink=name", "to=destination", "filter", "disabled", "left out=exclusions.filter"],
  },
  {
    path: "logging/metrics.txt",
    title: "Metrics made from logs",
    category: "logging",
    ...of("metrics.list", "metrics"),
    fields: ["metric=name", "filter", "description", "disabled"],
  },
  {
    path: "network/firewall-rules.txt",
    title: "Firewall rules",
    category: "network",
    ...of("firewalls.list", "items"),
    fields: [
      "rule=name",
      "network",
      "direction",
      "priority",
      "from=sourceRanges",
      "from tags=sourceTags",
      "to=destinationRanges",
      "to tags=targetTags",
      "allowed",
      "denied",
      "disabled",
      "logged=logConfig.enable",
    ],
  },
  {
    path: "network/networks.txt",
    title: "Networks",
    category: "network",
    ...of("networks.list", "items"),
    fields: [
      "network=name",
      "makes its own subnets=autoCreateSubnetworks",
      "peers=peerings.network",
    ],
  },
  {
    path: "network/subnets.txt",
    title: "Subnets and their flow logs",
    category: "network",
    ...of("subnetworks.aggregatedList", "items.*.subnetworks"),
    fields: [
      "subnet=name",
      "network",
      "region",
      "addresses=ipCidrRange",
      "flow logs=logConfig.enable",
      "private access to Google=privateIpGoogleAccess",
    ],
  },
  {
    path: "data/storage-buckets.txt",
    title: "Cloud Storage buckets",
    category: "data",
    call: "buckets.list",
    values: project,
    list: "items",
    next,
    fields: [
      "bucket=name",
      "location",
      "public access prevention=iamConfiguration.publicAccessPrevention",
      "uniform access=iamConfiguration.uniformBucketLevelAccess.enabled",
      "versioning=versioning.enabled",
      "KMS key=encryption.defaultKmsKeyName",
      "seconds kept=retentionPolicy.retentionPeriod",
      "retention locked=retentionPolicy.isLocked",
      "logs to=logging.logBucket",
      "made=timeCreated",
    ],
  },
  {
    path: "data/sql-instances.txt",
    title: "Cloud SQL instances",
    category: "data",
    ...of("sqlInstances.list", "items"),
    fields: [
      "database=name",
      "version=databaseVersion",
      "region",
      "public address=settings.ipConfiguration.ipv4Enabled",
      "TLS=settings.ipConfiguration.sslMode",
      "networks let in=settings.ipConfiguration.authorizedNetworks.value",
      "backups=settings.backupConfiguration.enabled",
      "backups kept=settings.backupConfiguration.backupRetentionSettings.retainedBackups",
      "point-in-time recovery=settings.backupConfiguration.pointInTimeRecoveryEnabled",
      "deletion protection=settings.deletionProtectionEnabled",
      "KMS key=diskEncryptionConfiguration.kmsKeyName",
      "availability=settings.availabilityType",
    ],
  },
  {
    path: "data/disks.txt",
    title: "Disks",
    category: "data",
    ...of("disks.aggregatedList", "items.*.disks"),
    fields: ["disk=name", "zone", "KMS key=diskEncryptionKey.kmsKeyName", "used by=users"],
  },
  {
    path: "data/kms-keys.txt",
    title: "KMS keys and their rotation",
    category: "data",
    each: [eachLocation("locations.list"), EACH_KEY_RING],
    call: "cryptoKeys.list",
    list: "cryptoKeys",
    next,
    fields: [
      "key=name",
      "purpose",
      "rotates every=rotationPeriod",
      "next rotation=nextRotationTime",
      "protection=versionTemplate.protectionLevel",
      "state=primary.state",
    ],
  },
  {
    path: "compute/instances.txt",
    title: "Virtual machines, without their metadata",
    category: "compute",
    ...of("instances.aggregatedList", "items.*.instances"),
    fields: [
      "machine=name",
      "zone",
      "state=status",
      "public address=networkInterfaces.accessConfigs.natIP",
      "network=networkInterfaces.network",
      "runs as=serviceAccounts.email",
      "may use=serviceAccounts.scopes",
      "secure boot=shieldedInstanceConfig.enableSecureBoot",
      "deletion protection=deletionProtection",
    ],
  },
  {
    path: "compute/run-services.txt",
    title: "Cloud Run services, without their environment variables",
    category: "compute",
    each: [eachLocation("runLocations.list")],
    call: "runServices.list",
    list: "services",
    next,
    fields: [
      "service=name",
      "reachable from=ingress",
      "open to anyone=invokerIamDisabled",
      "runs as=template.serviceAccount",
      "binary authorisation=binaryAuthorization.useDefault",
      "changed=updateTime",
      "by=lastModifier",
    ],
  },
  {
    path: "compute/clusters.txt",
    title: "Kubernetes clusters",
    category: "compute",
    call: "clusters.list",
    values: project,
    list: "clusters",
    fields: [
      "cluster=name",
      "location",
      "version=currentMasterVersion",
      "releases=releaseChannel.channel",
      "private nodes=privateClusterConfig.enablePrivateNodes",
      "networks let in=masterAuthorizedNetworksConfig.enabled",
      "network policy=networkPolicy.enabled",
      "secrets encrypted=databaseEncryption.state",
      "logs=loggingConfig.componentConfig.enableComponents",
      "shielded nodes=shieldedNodes.enabled",
      "binary authorisation=binaryAuthorization.evaluationMode",
    ],
  },
  {
    path: "configuration/services.txt",
    title: "Google services that are switched on",
    category: "configuration",
    ...of("services.list", "services"),
    fields: ["service=config.name", "title=config.title"],
  },
];
