import { MiB } from "@aa/core";
import type { ConnectorCall, ConnectorTable, Refusal } from "#src/connectors/calls.ts";

/** The Regions an import can be about, those in Australia and New Zealand first. */
export const AWS_REGIONS = {
  "ap-southeast-2": "Sydney",
  "ap-southeast-4": "Melbourne",
  "ap-southeast-6": "Auckland",
  "ap-southeast-1": "Singapore",
  "ap-northeast-1": "Tokyo",
  "ap-northeast-2": "Seoul",
  "ap-northeast-3": "Osaka",
  "ap-south-1": "Mumbai",
  "ca-central-1": "Canada Central",
  "eu-central-1": "Frankfurt",
  "eu-north-1": "Stockholm",
  "eu-west-1": "Ireland",
  "eu-west-2": "London",
  "eu-west-3": "Paris",
  "sa-east-1": "São Paulo",
  "us-east-1": "N. Virginia",
  "us-east-2": "Ohio",
  "us-west-1": "N. California",
  "us-west-2": "Oregon",
} as const;
export type AwsRegion = keyof typeof AWS_REGIONS;

/** The host of the AWS connector, as its consent names it. */
export const AWS_HOST = "amazonaws.com";
/** Where AWS keeps what belongs to no one Region, such as its users. */
const GLOBAL_REGION: AwsRegion = "us-east-1";

const MAX_BYTES = 32 * MiB;
type Calls = Readonly<Record<string, ConnectorCall>>;

interface AwsService {
  /** Set for a service with one host for every Region. */
  readonly global?: true;
  readonly json?: true;
  readonly calls: Calls;
}

/** The calls of an older service: a form naming the operation, answered in XML. */
const form = (version: string, operations: Readonly<Record<string, readonly string[]>>): Calls =>
  Object.fromEntries(
    Object.entries(operations).map(([Action, values]) => [
      Action,
      {
        path: "/",
        post: { form: true, fixed: { Action, Version: version }, values },
        maxBytes: MAX_BYTES,
      },
    ]),
  );

/** The calls of a service that takes JSON and names the operation in a header. */
const target = (prefix: string, operations: Readonly<Record<string, readonly string[]>>): Calls =>
  Object.fromEntries(
    Object.entries(operations).map(([name, values]) => [
      name,
      {
        path: "/",
        headers: {
          "x-amz-target": `${prefix}.${name}`,
          "content-type": "application/x-amz-json-1.1",
        },
        post: { values },
        maxBytes: MAX_BYTES,
      },
    ]),
  );

/** One setting of a bucket. */
const bucket = (setting: string): ConnectorCall => ({
  path: "/{bucket}",
  fixedQuery: { [setting]: "" },
  maxBytes: MiB,
});

const PAGED = ["MaxResults", "NextToken"];

/** Every call the AWS connector may make (decision 0015), by service: reads only. */
export const AWS_SERVICES = {
  sts: { calls: form("2011-06-15", { GetCallerIdentity: [] }) },
  iam: {
    global: true,
    calls: form("2010-05-08", {
      GetAccountSummary: [],
      GetAccountPasswordPolicy: [],
      ListUsers: ["Marker"],
      ListRoles: ["Marker"],
      ListMFADevices: ["UserName", "Marker"],
      ListAccessKeys: ["UserName", "Marker"],
      ListAttachedUserPolicies: ["UserName", "Marker"],
    }),
  },
  ec2: {
    calls: form("2016-11-15", {
      DescribeSecurityGroups: PAGED,
      DescribeFlowLogs: PAGED,
      DescribeInstances: PAGED,
      DescribeVpcs: PAGED,
      DescribeVolumes: PAGED,
      GetEbsEncryptionByDefault: [],
      DescribeRegions: [],
    }),
  },
  rds: { calls: form("2014-10-31", { DescribeDBInstances: ["Marker"] }) },
  s3: {
    calls: {
      ListBuckets: {
        path: "/",
        fixedQuery: { "max-buckets": "1000" },
        query: ["bucket-region", "continuation-token"],
        maxBytes: MAX_BYTES,
      },
      GetBucketEncryption: bucket("encryption"),
      GetPublicAccessBlock: bucket("publicAccessBlock"),
      GetBucketVersioning: bucket("versioning"),
      GetBucketLogging: bucket("logging"),
      GetBucketPolicyStatus: bucket("policyStatus"),
    },
  },
  cloudtrail: {
    json: true,
    calls: target("com.amazonaws.cloudtrail.v20131101.CloudTrail_20131101", {
      DescribeTrails: [],
      GetTrailStatus: ["Name"],
      LookupEvents: ["LookupAttributes", "StartTime", "EndTime", ...PAGED],
    }),
  },
  config: {
    json: true,
    calls: target("StarlingDoveService", {
      DescribeConfigurationRecorderStatus: [],
      DescribeComplianceByConfigRule: ["NextToken"],
    }),
  },
  kms: {
    json: true,
    calls: target("TrentService", {
      ListKeys: ["Marker"],
      DescribeKey: ["KeyId"],
      GetKeyRotationStatus: ["KeyId"],
    }),
  },
  logs: { json: true, calls: target("Logs_20140328", { DescribeLogGroups: ["nextToken"] }) },
  /** Names and settings only; the call that gives a secret's value is not here. */
  secretsmanager: { json: true, calls: target("secretsmanager", { ListSecrets: PAGED }) },
  guardduty: {
    json: true,
    calls: {
      ListDetectors: { path: "/detector", query: ["nextToken"], maxBytes: MiB },
      GetDetector: { path: "/detector/{detectorId}", maxBytes: MiB },
    },
  },
  securityhub: {
    json: true,
    calls: {
      GetEnabledStandards: { path: "/standards/get", post: { values: PAGED }, maxBytes: MAX_BYTES },
      GetFindings: {
        path: "/findings",
        post: { values: ["Filters", ...PAGED] },
        maxBytes: MAX_BYTES,
      },
    },
  },
  lambda: {
    json: true,
    calls: {
      ListFunctions: { path: "/2015-03-31/functions", query: ["Marker"], maxBytes: MAX_BYTES },
    },
  },
  backup: {
    json: true,
    calls: {
      ListBackupPlans: { path: "/backup/plans/", query: ["nextToken"], maxBytes: MAX_BYTES },
      ListProtectedResources: { path: "/resources/", query: ["nextToken"], maxBytes: MAX_BYTES },
    },
  },
} as const satisfies Readonly<Record<string, AwsService>>;
export type AwsServiceName = keyof typeof AWS_SERVICES;

/** AWS uses one status for many things, so a refusal is read by the code in it. */
const REFUSALS: readonly [Exclude<Refusal, undefined>, RegExp][] = [
  ["limit", /Throttl|RequestLimitExceeded|TooManyRequests|SlowDown/],
  [
    "key",
    /UnrecognizedClient|InvalidClientTokenId|InvalidAccessKeyId|SignatureDoesNotMatch|InvalidSignature|IncompleteSignature|ExpiredToken|RequestExpired|RequestTimeTooSkewed|AuthFailure/,
  ],
  [
    "not-set",
    /NoSuchEntity|NoSuchBucketPolicy|NoSuchPublicAccessBlock|EncryptionConfigurationNotFound|UnsupportedOperation|KMSInvalidState/,
  ],
  [
    "access",
    /AccessDenied|UnauthorizedOperation|AuthorizationError|OptInRequired|SubscriptionRequired|InvalidAccess|NotFoundException|NoSuchBucket/,
  ],
];

const refusal = (_: number, body: string): Refusal =>
  REFUSALS.find(([, codes]) => codes.test(body))?.[0];

/** One service's table in one Region: its host is made here, from the lists above only. */
export function awsTable(
  name: AwsServiceName,
  region: AwsRegion,
): { readonly table: ConnectorTable; readonly region: AwsRegion } {
  const service: AwsService = AWS_SERVICES[name];
  const isGlobal = service.global === true;
  return {
    region: isGlobal ? GLOBAL_REGION : region,
    table: {
      provider: "AWS",
      origin: `https://${isGlobal ? name : `${name}.${region}`}.${AWS_HOST}`,
      headers: { accept: service.json === true ? "application/json" : "application/xml" },
      calls: service.calls,
      refusal,
    },
  };
}
