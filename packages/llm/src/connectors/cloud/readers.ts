import { awsReader } from "#src/connectors/aws/reader.ts";
import { AWS_HOST } from "#src/connectors/aws/table.ts";
import { azureReader } from "#src/connectors/azure/reader.ts";
import { AZURE_HOST, AZURE_SIGN_IN_HOST } from "#src/connectors/azure/table.ts";
import type {
  CloudConnector,
  CloudReader,
  CloudReaderOptions,
} from "#src/connectors/cloud/types.ts";
import { googleReader } from "#src/connectors/google-cloud/reader.ts";
import { GOOGLE_HOST } from "#src/connectors/google-cloud/table.ts";
import { vercelReader } from "#src/connectors/vercel/reader.ts";
import { VERCEL_HOST } from "#src/connectors/vercel/table.ts";

/** Where a cloud connector's requests go. */
export interface CloudHost {
  /** As its consent names it. */
  readonly shown: string;
  /** One of its hosts, to tell whether requests go through a proxy. */
  readonly example: string;
}

export const CLOUD_HOSTS: Readonly<Record<CloudConnector, CloudHost>> = {
  vercel: { shown: VERCEL_HOST, example: VERCEL_HOST },
  aws: { shown: AWS_HOST, example: `iam.${AWS_HOST}` },
  "google-cloud": { shown: GOOGLE_HOST, example: `logging.${GOOGLE_HOST}` },
  azure: { shown: `${AZURE_HOST} and ${AZURE_SIGN_IN_HOST}`, example: AZURE_HOST },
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
