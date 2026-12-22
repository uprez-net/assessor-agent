import { chmod, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixtureAssets } from "@aa/controls/testing";
import {
  type AaErrorCode,
  AaErrorJson,
  type AuditEntry,
  err,
  InitReport,
  type KeyStorePort,
  memoryKeyStore,
  ok,
  systemClock,
} from "@aa/core";
import { AUDIT_TABLE } from "@aa/store/audit";
import { tempDataRoot, unwrap } from "@aa/store/testing";
import { closeEngagement, type OpenEngagement, openEngagement } from "#src/engagement/session.ts";
import type { ProgramDeps } from "#src/program.ts";
import { CANCELLED, nonInteractivePrompter, type Prompter } from "#src/prompt/prompter.ts";
import { type AaRun, runProgram } from "./run-aa.ts";

/** Synthetic secrets and names only (guardrail 6). */
export const PASSPHRASE = "synthetic test passphrase";
export const NAME = "Synthetic Widgets Pty Ltd";

/** A terminal that gives `answers` in order, whatever is asked, and records each question. */
export interface ScriptedPrompter extends Prompter {
  readonly asked: string[];
  /** The choice each select offered first, in order. */
  readonly initials: (string | undefined)[];
}

export function scriptedPrompter(answers: readonly (string | boolean)[]): ScriptedPrompter {
  const queue = [...answers];
  const asked: string[] = [];
  const initials: (string | undefined)[] = [];
  const next = <T>(message: string) => {
    asked.push(message);
    const answer = queue.shift();
    return Promise.resolve(answer === undefined ? err(CANCELLED) : ok(answer as T));
  };
  return {
    interactive: true,
    asked,
    initials,
    text: ({ message }) => next(message),
    select: ({ message, initialValue }) => {
      initials.push(initialValue);
      return next(message);
    },
    password: ({ message }) => next(message),
    confirm: ({ message }) => next(message),
  };
}

/** A file holding `text`, private to its owner, for `AA_PASSPHRASE_FILE`. */
export async function privateFile(folder: string, text: string): Promise<string> {
  const path = join(folder, `passphrase-${Bun.randomUUIDv7()}`);
  await writeFile(path, text, { mode: 0o600 });
  await chmod(path, 0o600);
  return path;
}

/** One data root, keychain and passphrase file, and `aa` run in process against them. */
export interface World {
  readonly dataRoot: string;
  readonly keyStore: KeyStorePort;
  readonly env: Record<string, string>;
  run(args: readonly string[], overrides?: Partial<ProgramDeps>): Promise<AaRun>;
  /** `aa init` with the synthetic answers; the report it printed. */
  init(...extra: string[]): Promise<InitReport>;
}

export async function newWorld(options: { keychain?: boolean } = {}): Promise<World> {
  const dataRoot = await tempDataRoot();
  const keyStore = memoryKeyStore({ available: options.keychain ?? true });
  const env = { AA_PASSPHRASE_FILE: await privateFile(dataRoot, `${PASSPHRASE}\n`) };
  const base: Partial<ProgramDeps> = {
    assets: fixtureAssets("2000.01", "2000.06"),
    keyStore,
    env,
    prompter: nonInteractivePrompter,
  };
  const run = (args: readonly string[], overrides: Partial<ProgramDeps> = {}) =>
    runProgram({ ...base, ...overrides }, [...args, "--data-dir", dataRoot]);
  const init = async (...extra: string[]) => {
    const result = await run(["init", "--name", NAME, "--class", "P", "--json", ...extra]);
    if (result.code !== 0) throw new Error(`aa init failed: ${result.stdout}${result.stderr}`);
    return InitReport.parse(JSON.parse(result.stdout));
  };
  return { dataRoot, keyStore, env, run, init };
}

/** The error code an `aa … --json` run printed. */
export const jsonErrorCode = (run: AaRun): AaErrorCode =>
  AaErrorJson.parse(JSON.parse(run.stdout)).code;

/** The engagement folders under a data root. */
export const engagementFolders = (dataRoot: string): Promise<string[]> =>
  readdir(join(dataRoot, "engagements")).catch(() => []);

/** Runs `use` on the engagement opened with its data key (it unlocks and locks once). */
export async function withOpened<T>(
  world: World,
  id: string,
  use: (opened: OpenEngagement) => Promise<T>,
): Promise<T> {
  const deps = { ...world, clock: systemClock, prompter: nonInteractivePrompter, warn: () => {} };
  const opened = await openEngagement(world.dataRoot, id, "any", deps);
  if (!opened.ok) throw new Error(opened.error.message);
  try {
    return await use(opened.value);
  } finally {
    unwrap(await closeEngagement(opened.value, "exit"));
  }
}

/** The engagement's audit entries in order, read with the data key. */
export const auditTrail = (world: World, id: string): Promise<AuditEntry[]> =>
  withOpened(world, id, async ({ store }) => {
    const entries: AuditEntry[] = [];
    for (const row of unwrap(store.sealedRows(AUDIT_TABLE, "seq"))) {
      const entry = unwrap(await store.get(AUDIT_TABLE, String(row.id)));
      if (entry === null) throw new Error("an audit row did not read back");
      entries.push(entry);
    }
    return entries;
  });
