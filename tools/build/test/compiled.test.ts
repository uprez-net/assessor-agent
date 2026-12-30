import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildConfig, outfile } from "#src/command.ts";
import { stubInkDevtools } from "#src/plugins.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
/** An Ink entry with top-level await, standing in for the CLI once it renders with Ink. */
const FIXTURE = join(import.meta.dir, "fixtures", "ink-entry.tsx");
const OUT_DIR = `dist/test-build-${Bun.randomUUIDv7()}`;
const BINARY = join(ROOT, outfile("host", OUT_DIR));
/** Bun names it after the binary, without the `.exe` of Windows. */
const SOURCE_MAP = `${BINARY.replace(/\.exe$/, "")}.map`;
const COMPILE_TIMEOUT = 120_000;
/** Ink's optional DevTools peer, never installed, and the address Ink's DevTools hook dials. */
const DEVTOOLS_PEER = "react-devtools-core";
const DEVTOOLS_PORT = 8097;
/** Ink's DevTools modules, none of which may be compiled in (PR #105 review B1). */
const INK_DEVTOOLS_FILES = [
  "ink/build/devtools.js",
  "ink/build/is-devtools-reachable.js",
  "ink/build/devtools-window-polyfill.js",
];

/** The product's build options for this machine, with the fixture as the only entry. */
const fixtureConfig = (): Bun.BuildConfig => ({
  ...buildConfig("host", ROOT, OUT_DIR),
  entrypoints: [FIXTURE],
});

/** The build's error messages, or none when it succeeds. */
async function buildErrors(config: Bun.BuildConfig): Promise<string[]> {
  try {
    const result = await Bun.build(config);
    return result.success ? [] : result.logs.map(String);
  } catch (error) {
    return error instanceof AggregateError ? error.errors.map(String) : [String(error)];
  }
}

/**
 * A working folder holding a `node_modules/react-devtools-core` (as an evidence folder may), which
 * is what Ink's `DEV=true` check resolves in a compiled binary. Laid out as the review's probe
 * (a name and `index.js`, no `main`), which the binary resolves: the old build dialled 8097 here.
 */
async function folderWithDevtoolsPeer(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "aa-devtools-"));
  const peer = join(folder, "node_modules", DEVTOOLS_PEER);
  await mkdir(peer, { recursive: true });
  await writeFile(join(peer, "package.json"), JSON.stringify({ name: DEVTOOLS_PEER }));
  await writeFile(join(peer, "index.js"), "module.exports = {};\n");
  return folder;
}

/** Runs the binary with `DEV=true` in `cwd` while counting connections to the DevTools port. */
async function runWithDevtoolsListener(cwd: string) {
  let connections = 0;
  const socket = { open: () => void connections++, data: () => {} };
  const listener = Bun.listen({ hostname: "127.0.0.1", port: DEVTOOLS_PORT, socket });
  try {
    const run = Bun.spawn([BINARY], { cwd, env: { DEV: "true" }, stdout: "pipe", stderr: "pipe" });
    const [exitCode, stdout] = await Promise.all([run.exited, new Response(run.stdout).text()]);
    await Bun.sleep(200);
    return { exitCode, stdout, connections };
  } finally {
    listener.stop(true);
  }
}

/** The fixture binary's build errors: built once, then run by the tests below. */
let fixtureBuildErrors: string[] = [];
beforeAll(async () => {
  fixtureBuildErrors = await buildErrors(fixtureConfig());
}, COMPILE_TIMEOUT);
afterAll(() => rm(join(ROOT, OUT_DIR), { recursive: true, force: true }));

describe("the product build compiles an Ink entry (#77 items 1 and 2)", () => {
  test(
    "the binary runs, with none of Ink's DevTools hook or React DevTools compiled in",
    async () => {
      expect(fixtureBuildErrors).toEqual([]);
      const run = Bun.spawnSync([BINARY], { env: {}, stderr: "pipe" });
      expect(new TextDecoder().decode(run.stdout)).toBe("ink rendered\n");
      expect(run.exitCode).toBe(0);
      const { sources } = (await Bun.file(SOURCE_MAP).json()) as { sources: string[] };
      expect(sources.some((source) => source.endsWith("ink/build/reconciler.js"))).toBe(true);
      for (const file of [...INK_DEVTOOLS_FILES, `/${DEVTOOLS_PEER}/`])
        expect(sources.filter((source) => source.includes(file))).toEqual([]);
      const binary = await Bun.file(BINARY).text();
      expect(binary).not.toContain(`node_modules/${DEVTOOLS_PEER}`);
      expect(binary).not.toContain(`localhost:${DEVTOOLS_PORT}`);
    },
    COMPILE_TIMEOUT,
  );

  test(
    "with DEV=true and react-devtools-core in the working folder, it connects nowhere",
    async () => {
      const folder = await folderWithDevtoolsPeer();
      try {
        const run = await runWithDevtoolsListener(folder);
        expect(run).toEqual({ exitCode: 0, stdout: "ink rendered\n", connections: 0 });
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
    COMPILE_TIMEOUT,
  );

  test(
    "without the plugin, Ink's DevTools module pulls in react-devtools-core, which does not resolve",
    async () => {
      const config = fixtureConfig();
      const plugins = (config.plugins ?? []).filter((plugin) => plugin !== stubInkDevtools);
      const errors = await buildErrors({ ...config, plugins });
      expect(errors.join("\n")).toContain(`Could not resolve: "${DEVTOOLS_PEER}"`);
    },
    COMPILE_TIMEOUT,
  );

  test(
    "without ESM output, bytecode rejects the top-level await",
    async () => {
      const { format: _esm, ...config } = fixtureConfig();
      const errors = await buildErrors(config);
      expect(errors.join("\n")).toContain('"await" can only be used inside an "async" function');
    },
    COMPILE_TIMEOUT,
  );
});
