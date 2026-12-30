import type { AuditLog } from "@aa/audit";
import { CONNECTOR_INFO } from "@aa/core";

/** What is said at each unlock of every import that did not finish (decision 0015), in one line. */
export function partialNotice({ connectors }: Pick<AuditLog, "connectors">): string | null {
  const sources = [...connectors.partial.values()].map(
    ({ connector, source }) => `${CONNECTOR_INFO[connector].name} (${source})`,
  );
  if (sources.length === 0) return null;
  return `An import did not finish: ${sources.join(", ")}. Its evidence is marked partial. Import it again, or keep it as it is under Connections.`;
}

/** True for evidence that came from an import that did not finish. */
export function partialEvidence({ connectors }: Pick<AuditLog, "connectors">) {
  const folders = [...connectors.partial.keys()].map((source) => `${source}/`);
  return (path: string): boolean => folders.some((folder) => path.startsWith(folder));
}
