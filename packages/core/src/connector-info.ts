import type { Connector } from "#src/constants.ts";

/** What each connector is, in the words every screen uses (Amendment A8; #303). */
export interface ConnectorInfo {
  readonly name: string;
  /** What it brings in, in a few words. */
  readonly brings: string;
}

export const CONNECTOR_INFO: Readonly<Record<Connector, ConnectorInfo>> = {
  github: { name: "GitHub", brings: "documents, and a security profile of the code" },
  vercel: { name: "Vercel", brings: "activity, deployments and settings" },
  aws: { name: "AWS", brings: "audit logs, access and settings" },
  "google-cloud": { name: "Google Cloud", brings: "audit logs, access and settings" },
  azure: { name: "Azure", brings: "activity logs, access and settings" },
};
