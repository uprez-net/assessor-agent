import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DESKTOP_NAME, MACOS_APP } from "@aa/core";
import type { Target } from "@aa/tools-build/targets";
import { inRealDist, ReleaseError, readProduct, say } from "#src/context.ts";
import { desktopProgram, hasDesktop, infoPlist, LINUX_ICON } from "#src/installer/desktop.ts";

/** Where `release desktop` lays out each target's app, and `release installer --desktop` reads it. */
export const DESKTOP_STAGE_DIR = "dist/desktop";

/** The app's icons, made from the product owner's artwork (apps/desktop/src-tauri/icons). */
const ICONS = "apps/desktop/src-tauri/icons";

/** One run of `release desktop`: the program `cargo build --release` made for `target`. */
export interface DesktopStageRun {
  readonly target: Target;
  readonly program: string;
  readonly outDir: string;
}

const copy = (from: string, to: string, mode: number): void => {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  chmodSync(to, mode);
};

/**
 * `release desktop`: lays out the built app for one target as every installer takes it
 * (P14-T16): the program with its icon on Linux, the program on Windows, and the app bundle
 * (program, Info.plist, icon) on macOS. Nothing else goes in: the app runs the installed `aa`.
 */
export function stageDesktop(run: DesktopStageRun): number {
  if (!hasDesktop(run.target)) throw new ReleaseError(`no desktop app for ${run.target}`);
  if (!existsSync(run.program)) throw new ReleaseError(`no such program: ${run.program}`);
  const out = join(inRealDist(run.outDir), run.target);
  rmSync(out, { recursive: true, force: true });
  copy(run.program, join(out, desktopProgram(run.target)), 0o755);
  if (run.target.startsWith("bun-darwin-")) {
    const contents = join(out, MACOS_APP, "Contents");
    writeFileSync(join(contents, "Info.plist"), infoPlist(readProduct(undefined).version));
    copy(join(ICONS, "icon.icns"), join(contents, "Resources", "icon.icns"), 0o644);
  } else if (run.target.startsWith("bun-linux-")) {
    copy(join(ICONS, "icon.png"), join(out, LINUX_ICON), 0o644);
  }
  say(`staged ${DESKTOP_NAME} for ${run.target} in ${run.outDir}/${run.target}`);
  return 0;
}
