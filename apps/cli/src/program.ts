import type { AssetReader } from "@aa/assets";
import type { ClockPort, DigestPort, KeyStorePort, Result, TimerPort } from "@aa/core";
import type {
  CloudConnector,
  CloudReader,
  CloudReaderOptions,
  GithubReader,
  GithubReaderOptions,
} from "@aa/llm";
import { Command } from "@commander-js/extra-typings";
import { registerAsk } from "#src/commands/ask.ts";
import { registerAudit } from "#src/commands/audit.ts";
import { registerControls } from "#src/commands/controls.ts";
import { registerDestroy } from "#src/commands/destroy.ts";
import { registerDoctor } from "#src/commands/doctor.ts";
import { registerExport } from "#src/commands/export.ts";
import { registerGaps } from "#src/commands/gaps.ts";
import { registerGui } from "#src/commands/gui.ts";
import { registerIndex } from "#src/commands/index-rebuild.ts";
import { registerIngest } from "#src/commands/ingest.ts";
import { registerInit } from "#src/commands/init.ts";
import { registerMap } from "#src/commands/map.ts";
import { registerMemory } from "#src/commands/memory.ts";
import { registerModel } from "#src/commands/model.ts";
import { registerParseWorker } from "#src/commands/parse-worker.ts";
import { registerReview } from "#src/commands/review.ts";
import { registerRfi } from "#src/commands/rfi.ts";
import { registerRules } from "#src/commands/rules.ts";
import { registerSeal } from "#src/commands/seal.ts";
import { registerSearch } from "#src/commands/search.ts";
import { registerSetup } from "#src/commands/setup.ts";
import { registerSupport } from "#src/commands/support.ts";
import { registerTui } from "#src/commands/tui.ts";
import { registerUnlockAndLock } from "#src/commands/unlock.ts";
import { registerUpdate } from "#src/commands/update.ts";
import type { Env } from "#src/data-root.ts";
import type { DoctorCheck } from "#src/doctor/report.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClient, ModelClientDeps } from "#src/model/client.ts";
import type { Prompter } from "#src/prompt/prompter.ts";
import type { ReviewTerminal } from "#src/review/run.ts";
import type { AppTerminal } from "#src/tui/terminal.ts";
import type { UpdateHost } from "#src/update/host.ts";
import { VERSION } from "#src/version.ts";
import { productionDeps } from "#src/wiring.ts";

/** What the command tree reads from outside itself; tests swap in fixtures. */
export interface ProgramDeps {
  readonly assets: AssetReader;
  readonly keyStore: KeyStorePort;
  readonly prompter: Prompter;
  readonly env: Env;
  readonly clock: ClockPort;
  /** The idle lock's timer (`aa review`); tests fire it themselves. */
  readonly timer: TimerPort;
  /** SHA-256 for the bundled ISM files' pins (FR-2). */
  readonly digest: DigestPort;
  /** argv that starts the parse worker (`aa __parse`) for the sandbox. */
  readonly parseCommand: readonly [string, ...string[]];
  /** `aa doctor`'s parse sandbox check, given the worker's argv; tests swap in one that fails. */
  readonly sandboxCheck: (command: readonly [string, ...string[]]) => Promise<DoctorCheck>;
  /** The engagement's chat model (`aa map`, `aa gaps`, `aa ask`); tests swap in a scripted one. */
  readonly chatModel: (
    engagement: OpenEngagement,
    deps: ModelClientDeps,
  ) => Promise<Result<ModelClient>>;
  /** Where `aa review` draws its screen; tests script the assessor's key presses. */
  readonly reviewTerminal: ReviewTerminal;
  /** Where `aa tui` draws the app; tests drive its controller themselves. */
  readonly appTerminal: AppTerminal;
  /** Reads a repository's documents from GitHub (Amendment A8); tests swap in synthetic ones. */
  readonly github: (options: GithubReaderOptions) => GithubReader;
  /** Reads a cloud provider's settings and logs (Amendment A8); tests swap in synthetic ones. */
  readonly cloud: (
    connector: CloudConnector,
    options: Pick<CloudReaderOptions, "key" | "signal">,
  ) => CloudReader;
  /** The project's releases, this install and the system's installer (`aa update`). */
  readonly updates: UpdateHost;
  /** The desktop sidecar's channel (`aa __gui`): request lines in on stdin, events out on stdout. */
  readonly guiChannel: {
    readonly input: () => ReadableStream<Uint8Array>;
    readonly write: (line: string) => void;
  };
}

/** What a command gets: the program's dependencies and where warnings go. */
export interface CommandDeps extends ProgramDeps {
  readonly warn: (line: string) => void;
  /** `--parallel N` of the command running (BUILD-SPEC, Concurrency); unset is 1. */
  readonly parallel?: number | undefined;
  /** Stops the work running (Esc or Stop in the apps); unset for a command, which Ctrl-C ends. */
  readonly signal?: AbortSignal | undefined;
}

const warn = (line: string): void => void process.stderr.write(line);

/**
 * Builds the `aa` command tree. Kept separate from main.ts so tests can drive it; any dependency
 * not given is the real one (wiring.ts).
 */
export function buildProgram(overrides: Partial<ProgramDeps> = {}): Command {
  const deps: CommandDeps = { ...productionDeps(), ...overrides, warn };
  const program = new Command()
    .name("aa")
    .description("Assessor Agent: a local-first assistant for IRAP assessors")
    .version(VERSION, "-v, --version", "print the version")
    .showHelpAfterError();
  registerInit(program, deps);
  registerUnlockAndLock(program, deps);
  registerModel(program, deps);
  registerDestroy(program, deps);
  registerIngest(program, deps);
  registerSearch(program, deps);
  registerIndex(program, deps);
  registerRules(program, deps);
  registerMap(program, deps);
  registerGaps(program, deps);
  registerAsk(program, deps);
  registerReview(program, deps);
  registerRfi(program, deps);
  registerMemory(program, deps);
  registerAudit(program, deps);
  registerExport(program, deps);
  registerSeal(program, deps);
  registerControls(program, deps);
  registerDoctor(program, deps);
  registerSetup(program, deps);
  registerSupport(program, deps);
  registerUpdate(program, deps);
  registerTui(program, deps);
  registerParseWorker(program);
  registerGui(program, deps);
  return program;
}
