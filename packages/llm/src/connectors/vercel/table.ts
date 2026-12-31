import { aaError, MiB } from "@aa/core";
import { type ConnectorTable, NOT_SET, RANGE_REFUSED } from "#src/connectors/calls.ts";

/** The one host the Vercel connector contacts. */
export const VERCEL_HOST = "api.vercel.com";

const PAGED = ["teamId", "limit", "until"];

/** The fields of an application's log lines that are asked for (decision 0016): no address. */
export const RUNTIME_LOG_FIELDS = [
  "projectId",
  "deploymentId",
  "environment",
  "source",
  "level",
  "requestMethod",
  "requestPath",
  "message",
] as const;

const NOT_IN_PLAN = aaError(
  "USER_ACCESS_REFUSED",
  "The team's Vercel plan does not include reading runtime logs",
);

/** Every call the Vercel connector may make (decision 0015): reads only. */
export const VERCEL_CALLS = {
  provider: "Vercel",
  origin: `https://${VERCEL_HOST}`,
  headers: { accept: "application/json" },
  calls: {
    /** What the key itself reaches. */
    token: { path: "/v5/user/tokens/current", maxBytes: MiB },
    team: { path: "/v2/teams/{teamId}", maxBytes: 4 * MiB },
    members: { path: "/v3/teams/{teamId}/members", query: ["limit", "until"], maxBytes: 8 * MiB },
    accessGroups: {
      path: "/v1/access-groups",
      query: ["teamId", "limit", "next"],
      maxBytes: 8 * MiB,
    },
    projects: { path: "/v10/projects", query: PAGED, maxBytes: 32 * MiB },
    /** Names and settings of environment variables; their values are dropped as they are read. */
    variables: { path: "/v10/projects/{projectId}/env", query: ["teamId"], maxBytes: 16 * MiB },
    firewall: {
      path: "/v1/security/firewall/config/active",
      query: ["projectId", "teamId"],
      maxBytes: 8 * MiB,
      statuses: { 404: NOT_SET },
    },
    domains: { path: "/v5/domains", query: PAGED, maxBytes: 8 * MiB },
    /** The activity log, asked by ISO times as Vercel's own command line does. */
    events: { path: "/v3/events", query: [...PAGED, "since", "projectIds"], maxBytes: 16 * MiB },
    drains: { path: "/v1/drains", query: ["teamId", "projectId"], maxBytes: 8 * MiB },
    /**
     * The runtime logs kept for a time range, as a bounded JSON reply, a page at a time. Vercel's
     * own command line asks the same, with the same header naming why.
     */
    runtimeLogs: {
      path: "/v1/observability/events",
      query: ["teamId"],
      headers: { "x-vercel-observability-query-reason": "aa/evidence-import" },
      post: {
        fixed: { event: "vercel.log", select: RUNTIME_LOG_FIELDS, order: "desc" },
        values: ["scope", "timeRange", "limit", "cursor"],
      },
      maxBytes: 16 * MiB,
      // Vercel refuses a range that starts before the logs it kept, which depends on the plan.
      statuses: { 400: RANGE_REFUSED, 402: NOT_IN_PLAN },
    },
    webhooks: { path: "/v1/webhooks", query: ["teamId", "projectId"], maxBytes: 8 * MiB },
    deployments: {
      path: "/v7/deployments",
      query: [...PAGED, "since", "projectId"],
      maxBytes: 32 * MiB,
    },
  },
} as const satisfies ConnectorTable;
export type VercelCall = keyof typeof VERCEL_CALLS.calls;
