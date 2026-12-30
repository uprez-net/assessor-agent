/**
 * @aa/llm: LlmPort, openai client wrapper, embeddings client, endpoint allow-list; and, as the one
 * package with network access, the project's releases on GitHub (decision 0014) and the connectors
 * (decision 0015).
 */
export const PACKAGE = "@aa/llm";
export * from "#src/allow-list.ts";
export * from "#src/api-key-lookup.ts";
export { DEFAULT_RETRY, DEFAULT_TIMEOUT_MS, type RetryPolicy } from "#src/call.ts";
export {
  catalogueOf,
  compareModels,
  type ListModelsOptions,
  listModelInfo,
  MAX_LISTED_MODELS,
} from "#src/catalogue/catalogue.ts";
export { kindFromId } from "#src/catalogue/classify.ts";
export { createLlmClient, type LlmClientOptions } from "#src/client.ts";
export { signedHeaders } from "#src/connectors/aws/sign.ts";
export { connectorKeyFrom } from "#src/connectors/cloud/credentials.ts";
export { CLOUD_HOSTS, cloudReader } from "#src/connectors/cloud/readers.ts";
export type {
  CloudConnector,
  CloudDocument,
  CloudRead,
  CloudReader,
  CloudReaderOptions,
  CloudScope,
  CloudScopes,
  TimeRange,
} from "#src/connectors/cloud/types.ts";
export { codeFilesIn, MAX_PROFILED_FILES } from "#src/connectors/github/code-files.ts";
export {
  type DocumentGroup,
  documentsIn,
  groupsOf,
  mayBeCollected,
} from "#src/connectors/github/documents.ts";
export {
  type GithubReader,
  type GithubReaderOptions,
  type GithubRepository,
  githubReader,
  isLfsPointer,
  type RepositoryFile,
  RepositoryName,
  type RepositorySnapshot,
} from "#src/connectors/github/reader.ts";
export { GITHUB_HOST } from "#src/connectors/github/table.ts";
export * from "#src/endpoint-host.ts";
export * from "#src/hosted-policy.ts";
export * from "#src/models-list.ts";
export * from "#src/probe.ts";
export * from "#src/provider-hosts.ts";
export * from "#src/provider-registry.ts";
export { connectorProxy } from "#src/proxy-env.ts";
export { githubReleases } from "#src/releases/github.ts";
export { unfenced } from "#src/structured.ts";
export { MAX_RESPONSE_BYTES } from "#src/transport.ts";
