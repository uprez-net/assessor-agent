import { NOT_OURS } from "#src/connectors/github/documents.ts";
import type { RepositoryFile } from "#src/connectors/github/reader.ts";

/** The most files the security profile reads, and the largest: one request each. */
export const MAX_PROFILED_FILES = 200;
const MAX_CODE_BYTES = 256 * 1024;

/** How the system is built, shipped and run: read first. */
const BUILD_AND_RUN =
  /(?:^|\/)(?:\.github\/(?:workflows\/.+|dependabot)\.ya?ml|\.gitlab-ci\.yml|azure-pipelines\.ya?ml|Jenkinsfile|(?:[\w.-]+\.)?Dockerfile|(?:docker-)?compose[\w.-]*\.ya?ml|package\.json|requirements[\w.-]*\.txt|pyproject\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|Cargo\.toml|[\w.-]+\.csproj|vercel\.json|next\.config\.\w+|nginx[\w.-]*\.conf|[\w.-]+\.tf)$/i;
const CODE =
  /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|cs|rb|php|scala|swift|sql|ya?ml|toml|bicep|conf|ini|sh|ps1)$/i;
/** Code whose name says that it protects something: read next. */
const PROTECTS =
  /(?:auth|login|session|permission|role|access|crypt|secur|middleware|secret|password|token|audit|log|cors|header|rate|valid|backup|firewall|network|storage|database|config|setting)/i;

function rank({ path, sizeBytes }: RepositoryFile): number | undefined {
  if (sizeBytes === 0 || sizeBytes > MAX_CODE_BYTES) return undefined;
  if (
    path
      .split("/")
      .slice(0, -1)
      .some((folder) => NOT_OURS.test(folder))
  )
    return undefined;
  if (BUILD_AND_RUN.test(path)) return 0;
  if (!CODE.test(path)) return undefined;
  return PROTECTS.test(path) ? 1 : 2;
}

/**
 * The code and settings files of a repository that say most about its security, those to read
 * first at the front; the caller takes up to `MAX_PROFILED_FILES`.
 */
export function codeFilesIn(files: readonly RepositoryFile[]): RepositoryFile[] {
  return files
    .flatMap((file) => {
      const place = rank(file);
      return place === undefined ? [] : [{ file, place }];
    })
    .sort((a, b) => a.place - b.place || (a.file.path < b.file.path ? -1 : 1))
    .map(({ file }) => file);
}
