import {
  aaError,
  err,
  type ModelName,
  type ModelProvider,
  ok,
  type Result,
  SetupAnswers,
} from "@aa/core";
import type { DoctorCheck, DoctorReport } from "#src/doctor/report.ts";
import { doctorDepsOf } from "#src/doctor/run.ts";
import type { CommandDeps } from "#src/program.ts";
import {
  checkInstall,
  checkServer,
  checkSetupKeychain,
  installedAt,
  resolveServer,
  type ServerCheck,
} from "#src/setup/checks.ts";
import { nextCommands, type SetupReport } from "#src/setup/report.ts";
import { VERSION } from "#src/version.ts";

/** The flags of `aa setup` that answer its questions ahead. */
export interface SetupFlags {
  readonly provider?: ModelProvider | undefined;
  readonly endpoint?: string | undefined;
  readonly chatModel?: string | undefined;
  readonly embeddingsModel?: string | undefined;
  /** `--from <file>`: the same answers as JSON (`SetupAnswers`); a flag wins over the file. */
  readonly from?: string | undefined;
}

const badFile = (detail: string) =>
  aaError("USER_INVALID_ARGUMENT", `The --from file cannot be used: ${detail}`);
const BAD_ANSWER = aaError(
  "USER_INVALID_ARGUMENT",
  "A setup answer is not valid: check the provider, the base URL and the model names",
);

async function fileAnswers(path: string | undefined): Promise<Result<Record<string, unknown>>> {
  if (path === undefined) return ok({});
  const file = Bun.file(path);
  if (!(await file.exists())) return err(badFile("there is no such file"));
  try {
    const parsed: unknown = JSON.parse(await file.text());
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? ok(parsed as Record<string, unknown>)
      : err(badFile("it is not a JSON object"));
  } catch {
    return err(badFile("it is not JSON"));
  }
}

/** The answers: the `--from` file's, with each flag given taking its place. */
export async function readAnswers(flags: SetupFlags): Promise<Result<SetupAnswers>> {
  const base = await fileAnswers(flags.from);
  if (!base.ok) return base;
  const given = Object.fromEntries(
    Object.entries({
      provider: flags.provider,
      endpoint: flags.endpoint,
      chatModel: flags.chatModel,
      embeddingsModel: flags.embeddingsModel,
    }).filter(([, value]) => value !== undefined),
  );
  const parsed = SetupAnswers.safeParse({ ...base.value, ...given });
  return parsed.success ? ok(parsed.data) : err(BAD_ANSWER);
}

/** What the steps found, put together with the version, the install folder and what next. */
export interface SetupParts {
  readonly server: ServerCheck;
  readonly chatModel: ModelName | null;
  readonly embeddingsModel: ModelName | null;
  readonly keychain: DoctorCheck;
  readonly doctor: DoctorReport;
}

export const setupReport = (parts: SetupParts): SetupReport => ({
  version: VERSION,
  installedAt: installedAt(),
  ...parts,
  next: nextCommands(parts.server, parts.chatModel, parts.embeddingsModel),
});

/**
 * `aa setup --non-interactive`: every step with no question, from the answers. An unreachable
 * model server is reported, not a failure (silent installs run before it is started); only the
 * answers themselves and the doctor's failed checks fail.
 */
export async function runSetupChecks(
  deps: CommandDeps,
  dataRoot: string,
  answers: SetupAnswers,
  allowHosted: boolean,
): Promise<Result<SetupReport>> {
  const choice = resolveServer(answers, allowHosted);
  if (!choice.ok) return choice;
  const server = await checkServer(choice.value, deps.env);
  const keychain = await checkSetupKeychain(deps);
  const doctor = await checkInstall(doctorDepsOf(deps), dataRoot);
  return ok(
    setupReport({
      server,
      chatModel: answers.chatModel ?? null,
      embeddingsModel: answers.embeddingsModel ?? null,
      keychain,
      doctor,
    }),
  );
}
