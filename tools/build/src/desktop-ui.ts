import { rm } from "node:fs/promises";
import { join } from "node:path";
import { DIST } from "#src/command.ts";
import { staysInRealDist } from "#src/paths.ts";
import { REPO_ROOT } from "#src/run.ts";
import { tailwindPlugin } from "#src/tailwind.ts";

/** Where the desktop webview's assets go; `tauri.conf.json` reads them from here (`frontendDist`). */
export const DESKTOP_UI_OUT = `${DIST}/desktop-ui`;
/** The webview's entry: an HTML page that loads `main.tsx` and the stylesheet (decision 0010). */
export const DESKTOP_UI_ENTRY = "apps/desktop/src/index.html";

const EXIT_BUILD_FAILED = 3;

/**
 * Bundles the desktop webview to static assets with Bun's own bundler: no bundler is added and
 * nothing is fetched. Its stylesheet is
 * compiled by Tailwind (decision 0013). Minified, with no source map shipped, so the app holds only what it runs.
 */
export async function buildDesktopUi(root: string = REPO_ROOT): Promise<boolean> {
  if (!staysInRealDist(root, DESKTOP_UI_OUT)) {
    process.stderr.write(`build refused: ${DESKTOP_UI_OUT} leads out of dist/\n`);
    return false;
  }
  const outdir = join(root, DESKTOP_UI_OUT);
  await rm(outdir, { recursive: true, force: true });
  const built = await Bun.build({
    entrypoints: [join(root, DESKTOP_UI_ENTRY)],
    outdir,
    target: "browser",
    minify: true,
    sourcemap: "none",
    plugins: [tailwindPlugin(root)],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  for (const log of built.logs) process.stderr.write(`${String(log)}\n`);
  return built.success;
}

if (import.meta.main) {
  buildDesktopUi().then(
    (ok) => {
      process.exitCode = ok ? 0 : EXIT_BUILD_FAILED;
    },
    () => {
      process.exitCode = EXIT_BUILD_FAILED;
    },
  );
}
