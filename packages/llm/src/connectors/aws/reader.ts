import { aaError, err, ok, type Result } from "@aa/core";
import { AWS_ACCOUNT_READS } from "#src/connectors/aws/reads-account.ts";
import { AWS_RESOURCE_READS } from "#src/connectors/aws/reads-resources.ts";
import { awsSigned } from "#src/connectors/aws/sign.ts";
import {
  AWS_REGIONS,
  AWS_SERVICES,
  type AwsRegion,
  type AwsServiceName,
  awsTable,
} from "#src/connectors/aws/table.ts";
import { xmlOf } from "#src/connectors/aws/xml.ts";
import { NOT_LISTED } from "#src/connectors/calls.ts";
import { type AwsKey, awsKeyOf, BAD_KEY } from "#src/connectors/cloud/credentials.ts";
import { type Ask, asker, cloudDocument, jsonOf, listAll } from "#src/connectors/cloud/engine.ts";
import { textAt } from "#src/connectors/cloud/fields.ts";
import { serviceOfCall } from "#src/connectors/cloud/services.ts";
import type { CloudReader, CloudReaderOptions } from "#src/connectors/cloud/types.ts";

const ROOT_KEY = aaError(
  "USER_KEY_REFUSED",
  "This key belongs to the root user of the AWS account, which can do anything. Make one for an IAM user or role that may only read",
);
const NO_ACCOUNT = aaError("INTERNAL_CONNECTOR_FAILED", "AWS did not say whose key this is");
const HOME: AwsRegion = "ap-southeast-2";
const IDENTITY = "GetCallerIdentityResponse.GetCallerIdentityResult";
/** The Regions the account has switched on: in any other, AWS says that the key itself is wrong. */
const ENABLED_REGIONS = {
  call: "DescribeRegions",
  list: "DescribeRegionsResponse.regionInfo.regionName",
};
const REGIONS = Object.entries(AWS_REGIONS) as [AwsRegion, string][];
const isRegion = (text: string | undefined): text is AwsRegion =>
  text !== undefined && Object.hasOwn(AWS_REGIONS, text);
const SERVICE_OF = serviceOfCall<AwsServiceName>(AWS_SERVICES);

/** Asks any call of `AWS_SERVICES` in one Region, each signed for its own service. */
function awsAsk(key: AwsKey, region: AwsRegion, options: CloudReaderOptions): Ask {
  const { signing, now, signal } = options;
  return async (call, values) => {
    const service = SERVICE_OF.get(call);
    if (service === undefined) return err(NOT_LISTED);
    const { table, region: signedFor } = awsTable(service, region);
    const authorise = awsSigned({ key, service, region: signedFor, signing, now });
    const read = "json" in AWS_SERVICES[service] ? jsonOf : xmlOf;
    return asker(table, { authorise, signal, read })(call, values);
  };
}

/** Reads one Region of an AWS account, and what the account has outside any Region. */
export function awsReader(options: CloudReaderOptions): CloudReader {
  const key = awsKeyOf(options.key.reveal());
  const askIn = (region: AwsRegion): Ask =>
    key === undefined ? async () => err(BAD_KEY) : awsAsk(key, region, options);
  const account = async (): Promise<Result<string>> => {
    const identity = await askIn(HOME)("GetCallerIdentity", {});
    if (!identity.ok) return identity;
    if (textAt(identity.value, `${IDENTITY}.Arn`)?.endsWith(":root") === true) return err(ROOT_KEY);
    const id = textAt(identity.value, `${IDENTITY}.Account`);
    return id === undefined ? err(NO_ACCOUNT) : ok(id);
  };
  return {
    reads: [...AWS_ACCOUNT_READS, ...AWS_RESOURCE_READS],
    account,
    async scopes() {
      const id = await account();
      if (!id.ok) return id;
      const listed = await listAll(askIn(HOME), ENABLED_REGIONS);
      if (!listed.ok && listed.error.code !== "USER_ACCESS_REFUSED") return listed;
      const enabled = new Set(listed.ok ? listed.value : Object.keys(AWS_REGIONS));
      return ok(
        REGIONS.filter(([region]) => enabled.has(region)).map(([region, place]) => ({
          label: `${place} (${region})`,
          source: `aws/${id.value}/${region}`,
          values: { region },
        })),
      );
    },
    async document(read, { values, source }, range) {
      if (!isRegion(values.region)) return err(NOT_LISTED);
      const at = { ...range, scope: values };
      return cloudDocument(askIn(values.region), read, at, { provider: "AWS", source });
    },
  };
}
