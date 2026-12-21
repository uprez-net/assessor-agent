import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";
import type { Target } from "@aa/tools-build/targets";
import { inRealDist, ReleaseError, readProduct, resolveEpoch, say } from "#src/context.ts";
import { listFiles } from "#src/files.ts";
import {
  DESKTOP_COMPONENT_PKG,
  DESKTOP_DIR,
  DESKTOP_NAME,
  desktopComponentPlist,
  desktopEntry,
  desktopPackageFile,
  hasDesktop,
  LINUX_ICON,
  MACOS_APP_ID,
  nfpmDesktopConfig,
} from "#src/installer/desktop.ts";
import { installShHeader } from "#src/installer/install-sh.ts";
import {
  binaryInRoot,
  formatsOf,
  type InstallerFormat,
  installerFile,
  LINUX_PACKAGE,
  MACOS,
  MACOS_PACKAGE_ID,
  modeOf,
  payloadPaths,
} from "#src/installer/layout.ts";
import { nfpmConfig, POSTINSTALL } from "#src/installer/linux.ts";
import {
  COMPONENT_PKG,
  CONCLUSION_HTML,
  conclusionHtml,
  distributionXml,
  postinstall,
  SETUP_COMMAND,
  setupCommand,
  UNINSTALL_SCRIPT,
  uninstallScript,
} from "#src/installer/macos.ts";
import { gzipStable, tarOf } from "#src/installer/tar.ts";
import {
  DESKTOP_BINDPATH,
  NOTICE_RTF,
  noticeRtf,
  PAYLOAD_BINDPATH,
  wixArch,
  wixSource,
} from "#src/installer/wix.ts";
import { PRODUCT_NAME } from "#src/version.ts";

/** Where each target's payload and generated sources are staged; never part of the output. */
export const INSTALLER_WORK_DIR = "dist/installer-work";

/** One run of `release installer`. */
export interface InstallerRun {
  /** The release folder (the draft) the installers are made from. */
  readonly fromDir: string;
  readonly outDir: string;
  readonly targets: readonly Target[];
  /** The staged desktop apps (`release desktop`); without it, no installer offers the app. */
  readonly desktopDir?: string | undefined;
}

/** What every builder of one target shares. */
interface TargetBuild {
  readonly version: string;
  readonly epoch: number;
  readonly target: Target;
  /** Absolute: the staged payload, the generated sources, the output file. */
  readonly stage: string;
  readonly work: string;
  readonly out: string;
  /** The payload's files, relative to `stage`. */
  readonly files: readonly string[];
  /** The target's staged desktop app and its files, when the installers offer it (P14-T16). */
  readonly desktop?: { readonly dir: string; readonly files: readonly string[] } | undefined;
}

/**
 * A packaging tool (CI only, decision 0009), from the environment variable that names it or else
 * from PATH. The release workflow installs each one pinned by version and SHA-256.
 */
const tool = (variable: string, fallback: string): string => process.env[variable] ?? fallback;

/** Runs a packaging tool; a failure stops the release. */
function exec(argv: readonly string[], cwd: string, env: Record<string, string> = {}): void {
  say(`$ ${argv.join(" ")}`);
  const proc = Bun.spawnSync([...argv], {
    cwd,
    env: { ...process.env, ...env },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (proc.exitCode !== 0) throw new ReleaseError(`${argv[0]} exited with ${proc.exitCode}`);
}

const write = (path: string, text: string, mode = 0o644): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
};

/** The self-extracting script: the generated header, then the reproducible payload. */
async function buildInstallSh(build: TargetBuild): Promise<void> {
  const entries = build.files.map((path) => ({
    path,
    mode: modeOf(path, build.target),
    data: new Uint8Array(readFileSync(join(build.stage, path))),
  }));
  for (const path of build.desktop?.files ?? []) {
    entries.push({
      path: `${DESKTOP_DIR}/${path}`,
      mode: path === DESKTOP_NAME ? 0o755 : 0o644,
      data: new Uint8Array(readFileSync(join(build.desktop?.dir ?? "", path))),
    });
  }
  const payload = gzipStable(tarOf(entries, build.epoch));
  const payloadSha256 = new Bun.CryptoHasher("sha256").update(payload).digest("hex");
  const header = installShHeader({
    version: build.version,
    target: build.target,
    payloadSha256,
    desktop: build.desktop !== undefined,
  });
  await Bun.write(build.out, Buffer.concat([Buffer.from(header), payload]));
  chmodSync(build.out, 0o755);
}

/** `.deb`, `.rpm` or `.apk` with nfpm, from the one Linux definition. */
function buildLinuxPackage(build: TargetBuild, format: "deb" | "rpm" | "apk"): void {
  const script = join(build.work, "postinstall.sh");
  write(script, POSTINSTALL, 0o755);
  const config = join(build.work, "nfpm.yaml");
  const definition = nfpmConfig({ ...build, postinstall: script });
  write(config, `${JSON.stringify(definition, null, 2)}\n`);
  exec(
    [
      tool("NFPM", "nfpm"),
      "package",
      "--config",
      config,
      "--packager",
      format,
      "--target",
      build.out,
    ],
    build.work,
    { SOURCE_DATE_EPOCH: String(build.epoch) },
  );
  if (build.desktop !== undefined && format !== "apk") buildDesktopPackage(build, format);
}

/** `assessor-agent-desktop` beside the `.deb` or `.rpm`: the app, its menu entry and icon. */
function buildDesktopPackage(build: TargetBuild, format: "deb" | "rpm"): void {
  const desktop = build.desktop;
  if (desktop === undefined) return;
  const root = posix.join(LINUX_PACKAGE.root, DESKTOP_DIR);
  const entry = join(build.work, `${PRODUCT_NAME}.desktop`);
  write(entry, desktopEntry(posix.join(root, DESKTOP_NAME), posix.join(root, LINUX_ICON)));
  const definition = nfpmDesktopConfig({
    ...build,
    format,
    stage: desktop.dir,
    files: desktop.files,
    entry,
  });
  const config = join(build.work, `nfpm-desktop-${format}.yaml`);
  write(config, `${JSON.stringify(definition, null, 2)}\n`);
  const out = join(dirname(build.out), desktopPackageFile(build.version, build.target, format));
  exec(
    [tool("NFPM", "nfpm"), "package", "--config", config, "--packager", format, "--target", out],
    build.work,
    {
      SOURCE_DATE_EPOCH: String(build.epoch),
    },
  );
  say(`wrote ${out}`);
}

/** The `.msi` with WiX v5 and its UI extension, whose DLL path `WIX_UI_EXT` names. */
function buildMsi(build: TargetBuild): void {
  const extension = process.env.WIX_UI_EXT;
  if (extension === undefined) throw new ReleaseError("set WIX_UI_EXT to WixToolset.UI.wixext.dll");
  const input = {
    version: build.version,
    target: build.target,
    desktop: build.desktop !== undefined,
  };
  write(join(build.work, "main.wxs"), wixSource(input));
  write(join(build.work, NOTICE_RTF), noticeRtf(input));
  exec(
    [
      tool("WIX", "wix"),
      "build",
      "main.wxs",
      "-arch",
      wixArch(build.target),
      "-ext",
      extension,
      "-bindpath",
      `${PAYLOAD_BINDPATH}=${build.stage}`,
      ...(build.desktop === undefined
        ? []
        : ["-bindpath", `${DESKTOP_BINDPATH}=${build.desktop.dir}`]),
      "-bindpath",
      build.work,
      "-o",
      build.out,
    ],
    build.work,
  );
}

/** The `.pkg` with the runner's `pkgbuild` and `productbuild`. */
function buildPkg(build: TargetBuild): void {
  const input = {
    version: build.version,
    target: build.target,
    desktop: build.desktop !== undefined,
  };
  if (build.desktop !== undefined) buildDesktopComponent(build, build.desktop.dir);
  const scripts = join(build.work, "scripts");
  write(join(scripts, "preinstall"), `#!/bin/sh\nrm -rf "${MACOS.root}"\nexit 0\n`, 0o755);
  write(join(scripts, "postinstall"), postinstall(input), 0o755);
  write(join(build.work, "resources", CONCLUSION_HTML), conclusionHtml(input));
  write(join(build.work, "distribution.xml"), distributionXml(input));
  exec(
    [
      "pkgbuild",
      "--root",
      build.stage,
      "--identifier",
      MACOS_PACKAGE_ID,
      "--version",
      build.version,
      "--install-location",
      MACOS.root,
      "--scripts",
      scripts,
      join(build.work, COMPONENT_PKG),
    ],
    build.work,
  );
  exec(
    [
      "productbuild",
      "--distribution",
      join(build.work, "distribution.xml"),
      "--resources",
      join(build.work, "resources"),
      "--package-path",
      build.work,
      build.out,
    ],
    build.work,
  );
}

/**
 * The `.pkg`'s desktop component: the app bundle into /Applications, never relocated to another
 * copy of it elsewhere on the disk.
 */
function buildDesktopComponent(build: TargetBuild, dir: string): void {
  const plist = join(build.work, "desktop-components.plist");
  write(plist, desktopComponentPlist());
  exec(
    [
      "pkgbuild",
      "--root",
      dir,
      "--component-plist",
      plist,
      "--identifier",
      MACOS_APP_ID,
      "--version",
      build.version,
      "--install-location",
      "/Applications",
      join(build.work, DESKTOP_COMPONENT_PKG),
    ],
    build.work,
  );
}

async function buildFormat(build: TargetBuild, format: InstallerFormat): Promise<void> {
  switch (format) {
    case "sh":
      return buildInstallSh(build);
    case "deb":
    case "rpm":
    case "apk":
      return buildLinuxPackage(build, format);
    case "msi":
      return buildMsi(build);
    case "pkg":
      return buildPkg(build);
  }
}

/**
 * Copies the target's payload from the release folder into a fresh stage, with each file's
 * mode set, and adds the macOS installer's own scripts. Returns the staged files.
 */
function stagePayload(from: string, stage: string, target: Target): string[] {
  rmSync(stage, { recursive: true, force: true });
  const files = payloadPaths(listFiles(from), target);
  if (!files.includes(binaryInRoot(target))) {
    throw new ReleaseError(`no ${binaryInRoot(target)} in the release folder`);
  }
  for (const path of files) {
    mkdirSync(dirname(join(stage, path)), { recursive: true });
    copyFileSync(join(from, path), join(stage, path));
    chmodSync(join(stage, path), modeOf(path, target));
  }
  if (!target.startsWith("bun-darwin-")) return files;
  write(join(stage, SETUP_COMMAND), setupCommand(), 0o755);
  write(join(stage, UNINSTALL_SCRIPT), uninstallScript(), 0o755);
  return [...files, SETUP_COMMAND, UNINSTALL_SCRIPT].sort();
}

/** The target's staged desktop app, when one was staged and the target has the app. */
function desktopOf(desktopDir: string | undefined, target: Target): TargetBuild["desktop"] {
  if (desktopDir === undefined || !hasDesktop(target)) return undefined;
  const dir = join(inRealDist(desktopDir), target);
  if (!existsSync(dir))
    throw new ReleaseError(`no desktop app staged for ${target} in ${desktopDir}`);
  return { dir, files: listFiles(dir) };
}

/** `release installer`: every installer of each target, from a release folder. */
export async function buildInstallers(run: InstallerRun): Promise<number> {
  const version = readProduct(undefined).version;
  const epoch = resolveEpoch(process.env);
  const from = inRealDist(run.fromDir);
  if (!existsSync(from)) throw new ReleaseError(`no such release folder: ${run.fromDir}`);
  const outDir = inRealDist(run.outDir);
  mkdirSync(outDir, { recursive: true });
  for (const target of run.targets) {
    const work = inRealDist(join(INSTALLER_WORK_DIR, target));
    rmSync(work, { recursive: true, force: true });
    const stage = join(work, "root");
    const files = stagePayload(from, stage, target);
    const desktop = desktopOf(run.desktopDir, target);
    for (const format of formatsOf(target)) {
      const name = installerFile(version, target, format);
      const out = join(outDir, name);
      await buildFormat({ version, epoch, target, stage, work, out, files, desktop }, format);
      say(`wrote ${run.outDir}/${name}`);
    }
  }
  return 0;
}
