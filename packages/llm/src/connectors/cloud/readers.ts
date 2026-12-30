import { awsReader } from "#src/connectors/aws/reader.ts";
import {
  AWS_HOST,
  AWS_REGIONS,
  AWS_SERVICES,
  type AwsRegion,
  type AwsServiceName,
  awsTable,
} from "#src/connectors/aws/table.ts";
import { azureReader } from "#src/connectors/azure/reader.ts";
import { AZURE_HOST, AZURE_SIGN_IN_HOST } from "#src/connectors/azure/table.ts";
import type { ConnectorTable } from "#src/connectors/calls.ts";
import type {
  CloudConnector,
  CloudReader,
  CloudReaderOptions,
} from "#src/connectors/cloud/types.ts";
import { googleReader } from "#src/connectors/google-cloud/reader.ts";
import {
  GOOGLE_HOST,
  GOOGLE_SERVICES,
  GOOGLE_SIGN_IN,
  type GoogleServiceName,
  googleTable,
} from "#src/connectors/google-cloud/table.ts";
import { vercelReader } from "#src/connectors/vercel/reader.ts";
import { VERCEL_HOST } from "#src/connectors/vercel/table.ts";

/** Where a cloud connector's requests go. */
export interface CloudHost {
  /** As its consent names it. */
  readonly shown: string;
  /** Every host it may ask, to tell whether any request goes through a proxy. */
  readonly all: readonly string[];
}

const hostOf = ({ origin }: Pick<ConnectorTable, "origin">) => new URL(origin).host;

/** In every Region, since the assessor agrees to the network before one is picked. */
const awsHosts = () =>
  (Object.keys(AWS_SERVICES) as AwsServiceName[]).flatMap((service) =>
    (Object.keys(AWS_REGIONS) as AwsRegion[]).map((region) =>
      hostOf(awsTable(service, region).table),
    ),
  );
const googleHosts = () => [
  hostOf(GOOGLE_SIGN_IN),
  ...(Object.keys(GOOGLE_SERVICES) as GoogleServiceName[]).map((name) => hostOf(googleTable(name))),
];

export const CLOUD_HOSTS: Readonly<Record<CloudConnector, CloudHost>> = {
  vercel: { shown: VERCEL_HOST, all: [VERCEL_HOST] },
  aws: { shown: AWS_HOST, all: awsHosts() },
  "google-cloud": { shown: GOOGLE_HOST, all: googleHosts() },
  azure: {
    shown: `${AZURE_HOST} and ${AZURE_SIGN_IN_HOST}`,
    all: [AZURE_HOST, AZURE_SIGN_IN_HOST],
  },
};

const READERS: Readonly<Record<CloudConnector, (options: CloudReaderOptions) => CloudReader>> = {
  vercel: vercelReader,
  aws: awsReader,
  "google-cloud": googleReader,
  azure: azureReader,
};

/** The reader of one cloud provider. */
export const cloudReader = (connector: CloudConnector, options: CloudReaderOptions): CloudReader =>
  READERS[connector](options);
