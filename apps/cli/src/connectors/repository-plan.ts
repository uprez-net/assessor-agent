import { ok, quotedName, type Result } from "@aa/core";
import type { EvidenceParser, LeftOut } from "@aa/ingest";
import {
  type GithubReader,
  isLfsPointer,
  type RepositoryFile,
  type RepositoryName,
  type RepositorySnapshot,
} from "@aa/llm";
import { codeProfile, PROFILE_PATH } from "#src/connectors/code-profile.ts";
import type { CollectionPlan } from "#src/connectors/collect.ts";

/** What was chosen from one repository, at the commit the assessor was shown. */
export interface RepositoryChoice {
  readonly repository: RepositoryName;
  readonly snapshot: RepositorySnapshot;
  readonly files: readonly RepositoryFile[];
  /** Also make the security profile of its code. */
  readonly profile: boolean;
}

/**
 * Reads one document, or says why it alone is left out. Any other failure, such as a revoked key,
 * ends the run. So does a document that is not found because the key lost the whole repository,
 * which GitHub answers in the same way.
 */
async function readDocument(
  reader: GithubReader,
  repository: RepositoryName,
  file: RepositoryFile,
): Promise<Result<Uint8Array | LeftOut>> {
  const read = await reader.document(repository, file);
  if (read.ok) return isLfsPointer(read.value) ? ok({ leftOut: "in_git_lfs" }) : read;
  if (read.error.code === "SECURITY_LIMIT_EXCEEDED") return ok({ leftOut: "input_too_large" });
  if (read.error.code !== "USER_NOT_FOUND") return read;
  const reached = await reader.reach(repository);
  return reached.ok ? ok({ leftOut: "unreadable" }) : reached;
}

/** What an import of `choice` collects. */
export function repositoryPlan(
  reader: GithubReader,
  { repository, snapshot, files, profile }: RepositoryChoice,
  { parse, stage }: { readonly parse: EvidenceParser; readonly stage: (text: string) => void },
): CollectionPlan {
  const { branch, commit, truncated } = snapshot;
  const documents = files.map((file) => ({
    path: file.path,
    note: () => `GitHub blob ${file.blob}`,
    read: () => readDocument(reader, repository, file),
  }));
  const ofCode = {
    path: PROFILE_PATH,
    note: () => "made by fixed rules from lines of the code, which it quotes",
    read: () => codeProfile({ reader, repository, snapshot, parse, stage }),
  };
  return {
    connector: "github",
    source: `github.com/${repository}`,
    version: commit,
    suppliedBy: `GitHub ${repository} at commit ${commit.slice(0, 12)}`,
    about: profile
      ? "Source code was read to make the security profile and was not kept, apart from the lines the profile quotes."
      : "Source code was not collected, only the documents below.",
    facts: [
      `Branch: ${quotedName(branch)}`,
      `Commit: ${commit}`,
      ...(truncated
        ? ["GitHub listed only part of this repository, because it has too many files."]
        : []),
    ],
    documents: profile ? [...documents, ofCode] : documents,
  };
}
