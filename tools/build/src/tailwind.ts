import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import type { BunPlugin } from "bun";
import { compile } from "tailwindcss";

/** The desktop webview's sources, where class names are looked for. */
const UI_SOURCES = "apps/desktop/src";
/** The stylesheet the page links, which imports Tailwind and the app's own sheets. */
const UI_STYLESHEET = /[\\/]apps[\\/]desktop[\\/]src[\\/]styles[\\/]index\.css$/;

/**
 * Every word in the sources that could be a class name. Tailwind ignores the ones it does not
 * know, so this only has to miss none: it splits at the characters no class name holds.
 */
export const classCandidates = (source: string): string[] => [
  ...new Set(source.split(/[\s"'`<>{};]+/).filter((word) => /^[a-z@![*-]/.test(word))),
];

/** Reads an imported stylesheet: a relative path, or one an installed package exports. */
async function loadStylesheet(id: string, base: string) {
  const path = id.startsWith(".") ? resolve(base, id) : createRequire(import.meta.url).resolve(id);
  return { path, base: dirname(path), content: await readFile(path, "utf8") };
}

/** Compiles the webview's stylesheet with the classes its sources use. */
export async function compileStylesheet(root: string, path: string): Promise<string> {
  const compiler = await compile(await readFile(path, "utf8"), {
    base: dirname(path),
    loadStylesheet,
  });
  const found = new Set<string>();
  for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan({
    cwd: join(root, UI_SOURCES),
    absolute: true,
  }))
    for (const word of classCandidates(await readFile(file, "utf8"))) found.add(word);
  return compiler.build([...found].sort());
}

/**
 * Tailwind in Bun's own bundler (decision 0013): the core package alone, in plain JavaScript. The
 * Tailwind CLI and Bun's plugin for it load native binaries, which this repo does not allow.
 */
export const tailwindPlugin = (root: string): BunPlugin => ({
  name: "tailwind",
  setup(build) {
    build.onLoad({ filter: UI_STYLESHEET }, async ({ path }) => ({
      contents: await compileStylesheet(root, path),
      loader: "css",
    }));
  },
});
