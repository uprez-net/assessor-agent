/**
 * @aa/sandbox: spawns aa __parse, framing over stdio, timeouts, memory watchdog, result
 * validation; and, as the one package that starts processes, a verified release's installer.
 */
export { SANDBOX_ERRORS, type SandboxFailure, sandboxFailureOf } from "#src/errors.ts";
export {
  type InstallerCommand,
  type InstallerOptions,
  installerEnv,
  queryPackages,
  runInstaller,
  startInstaller,
} from "#src/installer.ts";
export { DEFAULT_SANDBOX_LIMITS, MAX_INPUT_BYTES, type SandboxLimits } from "#src/limits.ts";
export type { ParseJob } from "#src/protocol.ts";
export { createParserRegistry, type ParserRegistry } from "#src/registry.ts";
export { platformRssProbe, type RssProbe } from "#src/rss.ts";
export { isParseWorkerEnv, parseInSandbox, type SandboxOptions } from "#src/runner.ts";
export { failOnStrayRejection, watchStrayRejections } from "#src/stray-rejections.ts";
export { runParseWorker, type WorkerIo } from "#src/worker.ts";
