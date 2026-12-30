import type { Blocked } from "#src/state/blocked.ts";

/** Beside a button that is off: what runs, and how to get past it. */
export function BlockedNote({ blocked }: { blocked: Blocked | null }) {
  if (blocked === null || blocked.why === null) return null;
  return <p className="field-hint">{blocked.why}</p>;
}
