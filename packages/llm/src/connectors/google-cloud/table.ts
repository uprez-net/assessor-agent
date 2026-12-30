import { MiB } from "@aa/core";
import type { ConnectorCall, ConnectorTable, Refusal } from "#src/connectors/calls.ts";

/** The hosts of the Google Cloud connector, as its consent names them. */
export const GOOGLE_HOST = "googleapis.com";

const SCOPES = "https://www.googleapis.com/auth/";
const READ_ONLY = `${SCOPES}cloud-platform.read-only`;
const MAX_BYTES = 32 * MiB;

interface GoogleService {
  /** What its token may be used for: the narrowest that the service takes. */
  readonly scope: string;
  readonly calls: Readonly<Record<string, ConnectorCall>>;
}

/** A listing whose pages are asked for with `pageToken`, `size` items at a time. */
const paged = (path: string, size: Readonly<Record<string, string>> = {}): ConnectorCall => ({
  path,
  fixedQuery: size,
  query: ["pageToken"],
  maxBytes: MAX_BYTES,
});
const COMPUTE = "/compute/v1/projects/{project}";
const compute = (path: string) => paged(`${COMPUTE}/${path}`, { maxResults: "500" });

/**
 * Every call the Google Cloud connector may make (decision 0015), by service: reads only. Three
 * services take no read-only token (IAM, Cloud SQL and Cloud KMS), so there the service account's
 * own roles are what stops a change, together with this list.
 */
export const GOOGLE_SERVICES = {
  cloudresourcemanager: {
    scope: READ_ONLY,
    calls: {
      "projects.search": {
        path: "/v3/projects:search",
        fixedQuery: { query: "state:ACTIVE" },
        query: ["pageToken"],
        maxBytes: MAX_BYTES,
      },
      "projects.getIamPolicy": {
        path: "/v3/projects/{project}:getIamPolicy",
        post: { values: ["options"] },
        maxBytes: MAX_BYTES,
      },
    },
  },
  logging: {
    scope: READ_ONLY,
    calls: {
      "entries.list": {
        path: "/v2/entries:list",
        post: { values: ["resourceNames", "filter", "orderBy", "pageSize", "pageToken"] },
        maxBytes: MAX_BYTES,
      },
      "sinks.list": paged("/v2/projects/{project}/sinks"),
      "logBuckets.list": paged("/v2/projects/{project}/locations/-/buckets"),
      "metrics.list": paged("/v2/projects/{project}/metrics"),
    },
  },
  compute: {
    scope: `${SCOPES}compute.readonly`,
    calls: {
      "instances.aggregatedList": compute("aggregated/instances"),
      "subnetworks.aggregatedList": compute("aggregated/subnetworks"),
      "disks.aggregatedList": compute("aggregated/disks"),
      "firewalls.list": compute("global/firewalls"),
      "networks.list": compute("global/networks"),
    },
  },
  storage: {
    scope: READ_ONLY,
    calls: {
      "buckets.list": {
        path: "/storage/v1/b",
        fixedQuery: { projection: "noAcl", maxResults: "500" },
        query: ["project", "pageToken"],
        maxBytes: MAX_BYTES,
      },
    },
  },
  serviceusage: {
    scope: READ_ONLY,
    calls: {
      "services.list": paged("/v1/projects/{project}/services", {
        filter: "state:ENABLED",
        pageSize: "200",
      }),
    },
  },
  run: {
    scope: `${SCOPES}run.readonly`,
    calls: {
      "runLocations.list": paged("/v1/projects/{project}/locations"),
      "runServices.list": paged("/v2/projects/{project}/locations/{location}/services"),
    },
  },
  container: {
    scope: `${SCOPES}container.read-only`,
    calls: {
      "clusters.list": {
        path: "/v1/projects/{project}/locations/-/clusters",
        maxBytes: MAX_BYTES,
      },
    },
  },
  iam: {
    scope: `${SCOPES}cloud-platform`,
    calls: {
      "serviceAccounts.list": paged("/v1/projects/{project}/serviceAccounts", { pageSize: "100" }),
      "serviceAccounts.keys.list": {
        path: "/v1/projects/{project}/serviceAccounts/{account}/keys",
        fixedQuery: { keyTypes: "USER_MANAGED" },
        maxBytes: MiB,
      },
      "roles.list": paged("/v1/projects/{project}/roles", { view: "FULL", pageSize: "300" }),
    },
  },
  sqladmin: {
    scope: `${SCOPES}sqlservice.admin`,
    calls: { "sqlInstances.list": paged("/v1/projects/{project}/instances") },
  },
  cloudkms: {
    scope: `${SCOPES}cloudkms`,
    calls: {
      "locations.list": paged("/v1/projects/{project}/locations"),
      "keyRings.list": paged("/v1/projects/{project}/locations/{location}/keyRings"),
      "cryptoKeys.list": paged(
        "/v1/projects/{project}/locations/{location}/keyRings/{keyRing}/cryptoKeys",
      ),
    },
  },
} as const satisfies Readonly<Record<string, GoogleService>>;
export type GoogleServiceName = keyof typeof GOOGLE_SERVICES;

const HEADERS = { accept: "application/json" };

export const googleTable = (name: GoogleServiceName): ConnectorTable => ({
  provider: "Google Cloud",
  origin: `https://${name}.${GOOGLE_HOST}`,
  headers: HEADERS,
  calls: GOOGLE_SERVICES[name].calls,
});

const refusal = (status: number, body: string): Refusal =>
  status === 400 && /invalid_grant|invalid_client/.test(body) ? "key" : undefined;

/** Where a signed service account key is exchanged for a token. */
export const GOOGLE_SIGN_IN = {
  provider: "Google Cloud",
  origin: `https://oauth2.${GOOGLE_HOST}`,
  headers: HEADERS,
  calls: {
    token: {
      path: "/token",
      post: {
        form: true,
        fixed: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer" },
        values: ["assertion"],
      },
      maxBytes: MiB,
    },
  },
  refusal,
} as const satisfies ConnectorTable;
