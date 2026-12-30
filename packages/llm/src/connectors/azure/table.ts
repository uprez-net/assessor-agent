import { MiB } from "@aa/core";
import type { ConnectorCall, ConnectorTable, Refusal } from "#src/connectors/calls.ts";

/** The hosts of the Azure connector: the one it reads from, and where it signs in. */
export const AZURE_HOST = "management.azure.com";
export const AZURE_SIGN_IN_HOST = "login.microsoftonline.com";

const MAX_BYTES = 32 * MiB;
/** Azure's services spell the token of the next page in two ways. */
export const SKIP_TOKENS = ["$skiptoken", "$skipToken"];

/** A listing of one subscription by a resource provider, in one version of its API. */
const listing = (
  path: string,
  version: string,
  more: Partial<ConnectorCall> = {},
): ConnectorCall => ({
  path: `/subscriptions/{subscription}${path}`,
  maxBytes: MAX_BYTES,
  ...more,
  fixedQuery: { "api-version": version, ...more.fixedQuery },
  query: [...SKIP_TOKENS, ...(more.query ?? [])],
});
const provided = (kind: string, version: string, more?: Partial<ConnectorCall>) =>
  listing(`/providers/Microsoft.${kind}`, version, more);

const refusal = (_: number, body: string): Refusal => {
  if (/invalid_client|unauthorized_client|invalid_grant|AADSTS\d+/.test(body)) return "key";
  return /MissingSubscriptionRegistration|SubscriptionNotRegistered/.test(body)
    ? "access"
    : undefined;
};

/** Every call the Azure connector may make (decision 0015): reads only. */
export const AZURE_CALLS = {
  provider: "Azure",
  origin: `https://${AZURE_HOST}`,
  headers: { accept: "application/json" },
  refusal,
  calls: {
    subscriptions: {
      path: "/subscriptions",
      fixedQuery: { "api-version": "2022-12-01" },
      query: SKIP_TOKENS,
      maxBytes: MAX_BYTES,
    },
    resources: listing("/resources", "2021-04-01"),
    roleAssignments: provided("Authorization/roleAssignments", "2022-04-01"),
    roleDefinitions: provided("Authorization/roleDefinitions", "2022-04-01"),
    customRoles: provided("Authorization/roleDefinitions", "2022-04-01", {
      fixedQuery: { $filter: "type eq 'CustomRole'" },
    }),
    policyAssignments: provided("Authorization/policyAssignments", "2026-07-01"),
    /** A summary, though Azure takes it as a POST. */
    policySummary: provided("PolicyInsights/policyStates/latest/summarize", "2024-10-01", {
      post: {},
    }),
    activityLog: provided("Insights/eventtypes/management/values", "2015-04-01", {
      query: ["$filter"],
    }),
    diagnosticSettings: provided("Insights/diagnosticSettings", "2021-05-01-preview"),
    logWorkspaces: provided("OperationalInsights/workspaces", "2022-10-01"),
    networkSecurityGroups: provided("Network/networkSecurityGroups", "2026-05-01"),
    publicAddresses: provided("Network/publicIPAddresses", "2026-05-01"),
    storageAccounts: provided("Storage/storageAccounts", "2026-09-01"),
    /** Without `$expand`, Azure leaves out who administers each server and how they sign in. */
    sqlServers: provided("Sql/servers", "2025-01-01", {
      fixedQuery: { $expand: "administrators/activedirectory" },
    }),
    keyVaults: provided("KeyVault/vaults", "2023-07-01"),
    virtualMachines: provided("Compute/virtualMachines", "2026-04-01"),
    webApps: provided("Web/sites", "2023-12-01"),
    defenderPlans: provided("Security/pricings", "2024-01-01"),
    secureScores: provided("Security/secureScores", "2020-01-01"),
    assessments: provided("Security/assessments", "2021-06-01"),
  },
} as const satisfies ConnectorTable;

/** Where an application's secret is exchanged for a token. */
export const AZURE_SIGN_IN = {
  provider: "Azure",
  origin: `https://${AZURE_SIGN_IN_HOST}`,
  headers: { accept: "application/json" },
  refusal,
  calls: {
    token: {
      path: "/{tenant}/oauth2/v2.0/token",
      post: {
        form: true,
        fixed: { grant_type: "client_credentials", scope: `https://${AZURE_HOST}/.default` },
        values: ["client_id", "client_secret"],
      },
      maxBytes: MiB,
    },
  },
} as const satisfies ConnectorTable;
