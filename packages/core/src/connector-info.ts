import type { Connector } from "#src/constants.ts";

/** What each connector is, in the words every screen uses (Amendment A8; #303). */
export interface ConnectorInfo {
  readonly name: string;
  /** What it brings in, in a few words. */
  readonly brings: string;
  /** False until its own pull request ships it: it is shown, and cannot be chosen. */
  readonly ready: boolean;
}

export const CONNECTOR_INFO: Readonly<Record<Connector, ConnectorInfo>> = {
  github: { name: "GitHub", brings: "documents in a repository", ready: true },
  vercel: { name: "Vercel", brings: "activity, deployments and settings", ready: false },
  aws: { name: "AWS", brings: "audit logs, access and settings", ready: false },
  "google-cloud": { name: "Google Cloud", brings: "audit logs, access and settings", ready: false },
  azure: { name: "Azure", brings: "activity logs, access and settings", ready: false },
};

/** Said of a connector that is not ready. */
export const CONNECTOR_NOT_READY = "Not available yet";
