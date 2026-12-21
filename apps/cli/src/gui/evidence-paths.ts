import { extname } from "node:path";
import type { EvidencePathCheck, EvidencePathKind } from "@aa/core";
import { checkEvidencePath } from "@aa/ingest";

/**
 * What each path queued for ingest is (#257), checked with `aa ingest`'s own `checkEvidencePath`,
 * so the app can flag a mistyped path before anything is sent: a folder, a ZIP archive (by its
 * extension, as the ingest walk treats it), another file, missing, or there but not readable.
 * Read-only: each path is examined, never opened, and nothing is written or audited.
 */
export async function checkEvidencePaths(paths: readonly string[]): Promise<EvidencePathCheck[]> {
  return Promise.all(
    paths.map(async (path): Promise<EvidencePathCheck> => ({ path, kind: await kindOf(path) })),
  );
}

async function kindOf(path: string): Promise<EvidencePathKind> {
  const found = await checkEvidencePath(path);
  if (!found.ok) return found.error.code === "USER_NOT_FOUND" ? "missing" : "unreadable";
  if (found.value.isDirectory()) return "folder";
  return extname(path).toLowerCase() === ".zip" ? "zip" : "file";
}
