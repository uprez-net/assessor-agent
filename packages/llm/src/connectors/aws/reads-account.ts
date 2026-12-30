import { textAt } from "#src/connectors/cloud/fields.ts";
import { token } from "#src/connectors/cloud/paging.ts";
import type { CloudRead, Parent, ReadAt } from "#src/connectors/cloud/types.ts";

/** What a listing of an older service is asked with, and where its answer holds `list`. */
export const inXml = (call: string, list: string) => ({
  call,
  list: `${call}Response.${call}Result.${list}`,
  next: token(`${call}Response.${call}Result.Marker`, "Marker"),
});

const USERS = inXml("ListUsers", "Users");
const EACH_USER: Parent = {
  ...USERS,
  as: (item) => ({ UserName: textAt(item, "UserName") }),
  label: "user=UserName",
};
const seconds = ({ from, to }: ReadAt) => ({
  StartTime: Math.floor(from.epochMilliseconds / 1000),
  EndTime: Math.floor(to.epochMilliseconds / 1000),
});
const NEXT_TOKEN = token("NextToken", "NextToken");

/** Who may do what in the account, and what it records and watches. */
export const AWS_ACCOUNT_READS: readonly CloudRead[] = [
  {
    path: "identity/account-summary.txt",
    title: "Account summary, with the root user's MFA and access keys",
    category: "identity",
    call: "GetAccountSummary",
    list: "GetAccountSummaryResponse.GetAccountSummaryResult.SummaryMap.entry",
    fields: ["setting=key", "value"],
  },
  {
    path: "identity/password-policy.txt",
    title: "Password policy",
    category: "identity",
    call: "GetAccountPasswordPolicy",
    list: "GetAccountPasswordPolicyResponse.GetAccountPasswordPolicyResult.PasswordPolicy",
    fields: [
      "shortest=MinimumPasswordLength",
      "symbols=RequireSymbols",
      "numbers=RequireNumbers",
      "capitals=RequireUppercaseCharacters",
      "small letters=RequireLowercaseCharacters",
      "expire=ExpirePasswords",
      "oldest in days=MaxPasswordAge",
      "earlier ones refused=PasswordReusePrevention",
    ],
  },
  {
    path: "identity/users.txt",
    title: "IAM users",
    category: "identity",
    ...USERS,
    fields: [
      "user=UserName",
      "arn=Arn",
      "made=CreateDate",
      "password last used=PasswordLastUsed",
      "permissions boundary=PermissionsBoundary.PermissionsBoundaryArn",
    ],
  },
  {
    path: "identity/user-mfa.txt",
    title: "MFA devices of each IAM user",
    category: "identity",
    each: [EACH_USER],
    ...inXml("ListMFADevices", "MFADevices"),
    fields: ["device=SerialNumber", "since=EnableDate"],
  },
  {
    path: "identity/user-access-keys.txt",
    title: "Access keys of each IAM user, without their ids",
    category: "identity",
    each: [EACH_USER],
    ...inXml("ListAccessKeys", "AccessKeyMetadata"),
    fields: ["key=Status", "made=CreateDate"],
  },
  {
    path: "identity/user-policies.txt",
    title: "Policies attached to each IAM user",
    category: "identity",
    each: [EACH_USER],
    ...inXml("ListAttachedUserPolicies", "AttachedPolicies"),
    fields: ["policy=PolicyName", "arn=PolicyArn"],
  },
  {
    path: "identity/roles.txt",
    title: "IAM roles and who may take them",
    category: "identity",
    ...inXml("ListRoles", "Roles"),
    fields: [
      "role=RoleName",
      "path=Path",
      "trusts=AssumeRolePolicyDocument@uri",
      "longest session in seconds=MaxSessionDuration",
      "made=CreateDate",
      "description=Description",
    ],
  },
  {
    path: "logging/changes.txt",
    title: "Changes and console sign-ins recorded by CloudTrail in this Region",
    category: "logging",
    ranged: true,
    call: "LookupEvents",
    values: (at) => ({
      ...seconds(at),
      MaxResults: 50,
      LookupAttributes: [{ AttributeKey: "ReadOnly", AttributeValue: "false" }],
    }),
    list: "Events",
    next: NEXT_TOKEN,
    fields: [
      "time=EventTime@s",
      "event=EventName",
      "service=EventSource",
      "by=Username",
      "on=Resources.ResourceName",
      "kind=Resources.ResourceType",
      "id=EventId",
    ],
  },
  {
    path: "logging/trails.txt",
    title: "CloudTrail trails",
    category: "logging",
    call: "DescribeTrails",
    list: "trailList",
    fields: [
      "trail=Name",
      "home Region=HomeRegion",
      "every Region=IsMultiRegionTrail",
      "whole organisation=IsOrganizationTrail",
      "global services=IncludeGlobalServiceEvents",
      "file validation=LogFileValidationEnabled",
      "bucket=S3BucketName",
      "log group=CloudWatchLogsLogGroupArn",
      "KMS key=KmsKeyId",
    ],
  },
  {
    path: "logging/trail-status.txt",
    title: "Whether each trail is recording",
    category: "logging",
    each: [
      {
        call: "DescribeTrails",
        list: "trailList",
        as: (item) => ({ Name: textAt(item, "TrailARN") }),
        label: "trail=Name",
      },
    ],
    call: "GetTrailStatus",
    fields: [
      "recording=IsLogging",
      "started=StartLoggingTime@s",
      "stopped=StopLoggingTime@s",
      "delivery error=LatestDeliveryError",
    ],
  },
  {
    path: "logging/log-groups.txt",
    title: "CloudWatch log groups and how long each is kept",
    category: "logging",
    call: "DescribeLogGroups",
    list: "logGroups",
    next: token("nextToken", "nextToken"),
    fields: [
      "log group=logGroupName",
      "days kept=retentionInDays",
      "KMS key=kmsKeyId",
      "deletion protection=deletionProtectionEnabled",
      "data protection=dataProtectionStatus",
      "made=creationTime@ms",
    ],
  },
  {
    path: "configuration/config-recorders.txt",
    title: "Whether AWS Config is recording",
    category: "configuration",
    call: "DescribeConfigurationRecorderStatus",
    list: "ConfigurationRecordersStatus",
    fields: ["recorder=name", "recording", "last result=lastStatus", "started=lastStartTime@s"],
  },
  {
    path: "configuration/config-rules.txt",
    title: "AWS Config rules and whether each is met",
    category: "configuration",
    call: "DescribeComplianceByConfigRule",
    list: "ComplianceByConfigRules",
    next: NEXT_TOKEN,
    fields: [
      "rule=ConfigRuleName",
      "result=Compliance.ComplianceType",
      "resources that fail=Compliance.ComplianceContributorCount.CappedCount",
    ],
  },
  {
    path: "configuration/guardduty.txt",
    title: "GuardDuty detectors",
    category: "configuration",
    each: [
      {
        call: "ListDetectors",
        list: "detectorIds",
        next: token("nextToken", "nextToken"),
        as: (item) => ({ detectorId: String(item) }),
        label: "detector=",
      },
    ],
    call: "GetDetector",
    fields: ["status", "findings sent=findingPublishingFrequency", "features", "made=createdAt"],
  },
  {
    path: "configuration/security-hub-standards.txt",
    title: "Security Hub standards that are switched on",
    category: "configuration",
    call: "GetEnabledStandards",
    list: "StandardsSubscriptions",
    next: NEXT_TOKEN,
    fields: ["standard=StandardsArn", "status=StandardsStatus"],
  },
  {
    path: "configuration/security-hub-failed.txt",
    title: "Security Hub checks that fail now",
    category: "configuration",
    call: "GetFindings",
    values: () => ({
      MaxResults: 100,
      Filters: {
        ComplianceStatus: [{ Value: "FAILED", Comparison: "EQUALS" }],
        RecordState: [{ Value: "ACTIVE", Comparison: "EQUALS" }],
      },
    }),
    list: "Findings",
    next: NEXT_TOKEN,
    fields: [
      "check=Title",
      "severity=Severity.Label",
      "on=Resources.Id",
      "requirements=Compliance.RelatedRequirements",
      "handled=Workflow.Status",
      "last seen=LastObservedAt",
    ],
  },
];
