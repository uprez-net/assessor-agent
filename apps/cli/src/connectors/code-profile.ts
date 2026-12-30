import { type AaErrorCode, ok, type Result } from "@aa/core";
import { type EvidenceParser, failureOf, type LeftOut } from "@aa/ingest";
import {
  codeFilesIn,
  type GithubReader,
  MAX_PROFILED_FILES,
  type RepositoryName,
  type RepositorySnapshot,
} from "@aa/llm";
import { SOURCE_BUNDLE, type SourceFile, sourceBundle } from "@aa/parse";

/** What the profile is called beside the repository's own documents. */
export const PROFILE_PATH = "security profile of the code.txt";

/** The most source the profile is made from, over all its files. */
const MAX_BUNDLE_BYTES = 16 * 1024 * 1024;

/** Failures about one file, which is then left out; any other ends the import. */
const ABOUT_ONE_FILE: ReadonlySet<AaErrorCode> = new Set([
  "USER_NOT_FOUND",
  "SECURITY_LIMIT_EXCEEDED",
]);

export interface ProfileRequest {
  readonly reader: GithubReader;
  readonly repository: RepositoryName;
  readonly snapshot: RepositorySnapshot;
  /** The parse sandbox: code is read for its meaning nowhere else. */
  readonly parse: EvidenceParser;
  readonly stage: (text: string) => void;
}

/** The files of code read one by one into memory; one that is gone or too large is left out. */
async function readCode({
  reader,
  repository,
  snapshot,
  stage,
}: ProfileRequest): Promise<Result<readonly SourceFile[]>> {
  const wanted = codeFilesIn(snapshot.files).slice(0, MAX_PROFILED_FILES);
  const files: SourceFile[] = [];
  let bytes = 0;
  for (const [index, file] of wanted.entries()) {
    bytes += file.sizeBytes;
    if (bytes > MAX_BUNDLE_BYTES) break;
    stage(`Reading code for the security profile: ${index + 1} of ${wanted.length} files`);
    const read = await reader.document(repository, file);
    if (read.ok) files.push({ path: file.path, text: new TextDecoder().decode(read.value) });
    else if (!ABOUT_ONE_FILE.has(read.error.code)) return read;
  }
  // A key that lost the repository gets "not found" for every file.
  const reached = files.length < wanted.length ? await reader.reach(repository) : ok(undefined);
  return reached.ok ? ok(files) : reached;
}

/**
 * The security profile of a repository's code (#303): fixed rules, run in the parse sandbox, quote
 * the lines that show how it signs people in, encrypts, logs and is built. No model takes part, and
 * no other code is kept. It names its commit, so each line can be checked at the client.
 */
export async function codeProfile(request: ProfileRequest): Promise<Result<Uint8Array | LeftOut>> {
  const { repository, snapshot, parse } = request;
  const files = await readCode(request);
  if (!files.ok) return files;
  const bytes = new TextEncoder().encode(sourceBundle(files.value));
  const profiled = await parse({ mediaType: SOURCE_BUNDLE, bytes });
  // The documents of the same import are still good, so only the profile is left out.
  if (!profiled.ok) return ok({ leftOut: failureOf(profiled.error) });
  const text = [
    `Security profile of the code in github.com/${repository}`,
    `Commit: ${snapshot.commit}`,
    `Made by fixed rules in Assessor Agent from ${files.value.length} files, out of ${codeFilesIn(snapshot.files).length} files of code and settings. No model wrote any of it.`,
    "Each entry quotes a line that is in the code. It does not show that the control works or is used. What was not seen may be in a file that was not read.",
    "",
    ...profiled.value.segments.flatMap((segment) => [segment.text, ""]),
  ].join("\n");
  return ok(new TextEncoder().encode(text));
}
