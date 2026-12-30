import { mock } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import * as realFs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Loaded before every test run (`bunfig.toml`); it changes something only on a Windows computer.
 *
 * - A temp folder that a store left open still holds cannot be removed there, so that clean-up does
 *   not fail its test. Windows clears the folder later.
 * - A link to a file needs Developer Mode or an administrator. Where Windows refuses one,
 *   `AA_NO_FILE_LINKS` is set and the tests that need one are left out; CI stops instead.
 */
if (process.platform === "win32") {
  const real = { ...realFs };
  const rm: typeof real.rm = async (path, options) => {
    try {
      await real.rm(path, options);
    } catch (cause) {
      const busy = (cause as { code?: string }).code === "EBUSY";
      if (!busy || !String(path).startsWith(tmpdir())) throw cause;
    }
  };
  mock.module("node:fs/promises", () => ({ ...real, rm, default: { ...real, rm } }));

  const probe = mkdtempSync(join(tmpdir(), "aa-file-link-"));
  try {
    symlinkSync(join(probe, "target"), join(probe, "link"), "file");
  } catch (cause) {
    if (process.env.CI !== undefined) throw cause;
    process.env.AA_NO_FILE_LINKS = "1";
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}
