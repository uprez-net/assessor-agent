import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type AaError,
  aaError,
  EvalMatrix,
  err,
  exitCodeFor,
  IsmId,
  ok,
  parallelOf,
  parseJson,
  type Result,
} from "@aa/core";
import type { Environment } from "@aa/llm";
import { matrixMarkdown } from "#src/markdown/matrix.ts";
import { reportMarkdown } from "#src/markdown/report.ts";
import { everyControlFailed, failureText } from "#src/matrix/failures.ts";
import {
  type ControlChoice,
  type MatrixOptions,
  type MatrixOutput,
  runMatrix,
} from "#src/matrix/run.ts";

/**
 * `bun run eval:matrix`: the one command that runs the model matrix (P4-T3) and writes, in
 * `--out`, each entry's run, report (JSON and Markdown) and the matrix comparison table
 * (`matrix.json`, `matrix.md`). Errors print as `CODE: message` and exit 1, 2 or 3 as `aa` does;
 * no message ever holds an API key.
 */

export const USAGE =
  "usage: bun run eval:matrix --matrix <matrix.json> --out <dir> [--controls subset|all|ISM-0041,ISM-0043] [--questions] [--parallel N] [--dry-run] [--pack <dir>]\n";

const BAD_ARGS = aaError("USER_INVALID_ARGUMENT", USAGE.trim());
const BAD_MATRIX = aaError("USER_INVALID_ARGUMENT", "The matrix file is not a valid EvalMatrix");

export interface MatrixArgs {
  readonly matrix: string;
  readonly out: string;
  readonly controls: ControlChoice;
  readonly dryRun: boolean;
  readonly pack: string | undefined;
  readonly questions?: true;
  /** `--parallel N`: controls proposed at once and model requests in flight (1 to 16). */
  readonly parallel?: number;
}

function controlChoice(text: string, bad: AaError): Result<ControlChoice> {
  if (text === "subset" || text === "all") return ok(text);
  const ids = text.split(",").map((id) => IsmId.safeParse(id.trim()));
  return ids.every((id) => id.success) ? ok(ids.map((id) => id.data as IsmId)) : err(bad);
}

/** The matrix options of `argv`; `bad` is the usage error a wrong one gives. */
export function readArgs(argv: readonly string[], bad = BAD_ARGS): Result<MatrixArgs> {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        matrix: { type: "string" },
        out: { type: "string" },
        controls: { type: "string", default: "subset" },
        "dry-run": { type: "boolean", default: false },
        pack: { type: "string" },
        questions: { type: "boolean" },
        parallel: { type: "string" },
      },
      strict: true,
      allowPositionals: false,
    });
    const controls = controlChoice(values.controls, bad);
    const parallel = values.parallel === undefined ? undefined : Number(values.parallel);
    const badParallel =
      parallel !== undefined &&
      (parallelOf(parallel) !== parallel || values.parallel?.trim() === "");
    if (values.matrix === undefined || values.out === undefined || !controls.ok || badParallel) {
      return err(bad);
    }
    const { matrix, out, pack } = values;
    return ok({
      matrix,
      out,
      controls: controls.value,
      dryRun: values["dry-run"],
      pack,
      ...(values.questions && { questions: true }),
      ...(parallel !== undefined && { parallel }),
    });
  } catch {
    return err(bad);
  }
}

export async function readMatrix(path: string): Promise<Result<EvalMatrix>> {
  const file = Bun.file(path);
  if (!(await file.exists())) return err(aaError("USER_NOT_FOUND", "The matrix file is missing"));
  return parseJson(EvalMatrix, await file.text(), (cause) =>
    aaError(BAD_MATRIX.code, BAD_MATRIX.message, cause),
  );
}

export const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Writes every output file; returns the comparison table. */
async function writeOutputs(dir: string, output: MatrixOutput): Promise<string> {
  await mkdir(dir, { recursive: true });
  const table = matrixMarkdown(output.result);
  const files: [string, string][] = [
    ["matrix.json", json(output.result)],
    ["matrix.md", table],
  ];
  output.result.entries.forEach(({ label, report }, at) => {
    files.push([`${label}.run.json`, json(output.runs[at])]);
    files.push([`${label}.report.json`, json(report)]);
    files.push([`${label}.report.md`, reportMarkdown(report)]);
  });
  for (const [name, text] of files) await Bun.write(join(dir, name), text);
  return table;
}

/** What `runMatrix` is asked from the command's options. */
export const matrixOptions = (
  args: MatrixArgs,
  matrix: EvalMatrix,
  env: Environment,
): MatrixOptions => ({
  matrix,
  controls: args.controls,
  dryRun: args.dryRun,
  env,
  ...(args.pack !== undefined && { packDir: args.pack }),
  ...(args.questions === true && { questions: true }),
  ...(args.parallel !== undefined && { parallel: args.parallel }),
});

export interface CliIo {
  readonly env: Environment;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** The process's environment and output streams. */
export const PROCESS_IO: CliIo = {
  env: process.env,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

/** Prints `error` as `CODE: message` and gives its exit code. */
export const failer = (io: CliIo) => (error: AaError) => {
  io.stderr(`${error.code}: ${error.message}\n`);
  return exitCodeFor(error.code);
};

/** Runs the command; returns the exit code. */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  const fail = failer(io);
  const args = readArgs(argv);
  if (!args.ok) return fail(args.error);
  const matrix = await readMatrix(args.value.matrix);
  if (!matrix.ok) return fail(matrix.error);
  const output = await runMatrix(matrixOptions(args.value, matrix.value, io.env));
  if (!output.ok) return fail(output.error);
  io.stdout((await writeOutputs(args.value.out, output.value)) + failureText(output.value));
  const failed = everyControlFailed(output.value);
  return failed === undefined ? 0 : fail(failed);
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2), PROCESS_IO));
}
