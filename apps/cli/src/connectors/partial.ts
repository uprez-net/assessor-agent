import type { AuditLog } from "@aa/audit";
import { CONNECTOR_INFO } from "@aa/core";

/** What is said at each unlock of every import that did not finish (decision 0015), in one line. */
export function partialNotice({ connectors }: Pick<AuditLog, "connectors">): string | null {
  const names = [...connectors.partial.values()].map(
    ({ connector, source }) => `${CONNECTOR_INFO[connector].name} (${source})`,
  );
  if (names.length === 0) return null;
  const sources = [...new Set(names)];
  return `An import did not finish: ${sources.join(", ")}. Its evidence is marked partial. Import it again, or keep it as it is under Connections.`;
}

/** True for evidence that an unfinished import asked for, and no later one has collected. */
export function partialEvidence({ connectors }: Pick<AuditLog, "connectors">) {
  const paths = [...connectors.partial.values()].flatMap(({ source, documents }) =>
    documents.map((path) => `${source}/${path}`),
  );
  const partial = new Set(paths);
  return (path: string): boolean => partial.has(path);
}
