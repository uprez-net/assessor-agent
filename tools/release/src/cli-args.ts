import { USAGE as BUILD_USAGE, parseArgs as parseTargets } from "@aa/tools-build/cli-args";
import { isDistSubfolder } from "@aa/tools-build/paths";
import { isTarget, TARGETS, type Target } from "@aa/tools-build/targets";
import { DESKTOP_STAGE_DIR } from "#src/installer/desktop-stage.ts";

/** Default release folder, relative to the repo root. */
export const RELEASE_DIR = "dist/release";
/** Defaults of `installer`: the draft it reads and the folder it writes the installers to. */
export const DRAFT_DIR = "dist/draft";
export const INSTALLERS_DIR = "dist/installers";

export type Command =
  | { readonly name: "build"; readonly outDir: string; readonly targets: readonly Target[] }
  | { readonly name: "reproduce"; readonly targets: readonly Target[] }
  | { readonly name: "sbom" | "licences" | "bundle" | "checksums"; readonly outDir: string }
  | {
      readonly name: "installer";
      readonly fromDir: string;
      readonly outDir: string;
      readonly targets: readonly Target[];
      /** The staged desktop apps (`release desktop`), when the installers offer the app. */
      readonly desktopDir?: string;
    }
  | {
      readonly name: "desktop";
      readonly target: Target;
      readonly program: string;
      readonly outDir: string;
    }
  | { readonly name: "compare"; readonly first: string; readonly second: string }
  | { readonly name: "version"; readonly tag: string | undefined }
  | { readonly name: "prepare" | "notes" }
  | { readonly name: "check-pr"; readonly base: string };

export type ParsedCommand =
  | { readonly ok: true; readonly command: Command }
  | { readonly ok: false; readonly message: string };

export const USAGE = `usage: bun tools/release/src/cli.ts <command>
  build [--out <dir>] [<targets>]   reproducible build of every (or the given) target
  reproduce [<targets>]             build twice from clean folders and compare SHA-256
  sbom [--out <dir>]                write the CycloneDX SBOM
  licences [--out <dir>]            write the licence report, licence texts and third-party notices;
                                    fails on a disallowed or missing package
  bundle [--out <dir>]              add the install, model setup and support guides to a release
                                    folder; fails unless every target, the SBOM and licences are in it
  checksums [--out <dir>]           write <dir>/SHA256SUMS over every file in <dir>
  installer [--from <dir>] [--out <dir>] [--desktop <dir>] <targets>
                                    build each target's installers (.msi, .pkg, .deb, .rpm, .apk,
                                    install.sh) from a release folder (default ${DRAFT_DIR} into
                                    ${INSTALLERS_DIR}); needs the packaging tools (docs/release.md);
                                    with --desktop, each offers the desktop app staged there
  desktop --target <target> --program <path> [--out <dir>]
                                    lay out the built desktop app for the installers (default
                                    ${DESKTOP_STAGE_DIR})
  compare <SHA256SUMS> <SHA256SUMS> fail unless the two checksum files list the same files and hashes
  version [--tag <vX.Y.Z>]          print the release version; fail if the tag does not match
  prepare                           bump the version as changelog/next.md asks and rename it
                                    changelog/v<version>.md (docs/release.md, Cutting a release)
  check-pr --base <ref>             fail unless HEAD is a valid release into <ref> (origin/main)
  notes                             print the release notes of the current version
<dir> is a folder under dist/ (default ${RELEASE_DIR}).
<targets> is --all (the default), or --target <target> once per target, for example
  --target bun-linux-x64 --target bun-darwin-arm64
targets: ${TARGETS.join(", ")}`;

const fail = (message = ""): ParsedCommand => ({
  ok: false,
  message: message === "" ? USAGE : `${message}\n${USAGE}`,
});

/**
 * Splits an optional `--<flag> <value>` out of the arguments, wherever it stands. `present` says
 * whether the flag was given, so a flag with no value can be told from no flag.
 */
function takeOption(
  args: readonly string[],
  flag: string,
): { present: boolean; value: string | undefined; rest: string[] } {
  const at = args.indexOf(flag);
  if (at === -1) return { present: false, value: undefined, rest: [...args] };
  return {
    present: true,
    value: args[at + 1],
    rest: [...args.slice(0, at), ...args.slice(at + 2)],
  };
}

/** A `--<flag> <folder under dist/>` option, or `fallback` when it is not given. */
function withDir(
  args: readonly string[],
  flag: string,
  fallback: string,
): { dir: string; rest: string[] } | string {
  const { present, value, rest } = takeOption(args, flag);
  if (present && value === undefined) return `${flag} needs a folder under dist/`;
  const dir = value ?? fallback;
  return isDistSubfolder(dir) ? { dir, rest } : `not a folder under dist/: ${dir}`;
}

/** An optional folder under dist/: absent, given, or an error message. */
function optionalDir(
  args: readonly string[],
  flag: string,
): { dir: string | undefined; rest: string[] } | string {
  const { present, value, rest } = takeOption(args, flag);
  if (!present) return { dir: undefined, rest };
  if (value === undefined) return `${flag} needs a folder under dist/`;
  return isDistSubfolder(value) ? { dir: value, rest } : `not a folder under dist/: ${value}`;
}

function withOutDir(args: readonly string[]): { outDir: string; rest: string[] } | string {
  const out = withDir(args, "--out", RELEASE_DIR);
  return typeof out === "string" ? out : { outDir: out.dir, rest: out.rest };
}

/** The targets, or an error message (tools/build's own usage text replaced by ours). */
function targetsOf(args: readonly string[]): readonly Target[] | string {
  const parsed = parseTargets(args.length === 0 ? ["--all"] : args);
  if (parsed.ok) {
    const targets = parsed.targets.filter(isTarget);
    return targets.length === parsed.targets.length
      ? targets
      : "a release builds named targets, not --host";
  }
  const reason = parsed.message.replace(BUILD_USAGE, "").trim();
  return reason === "" ? "expected --all or --target <target>, once per target" : reason;
}

/** Parses the release tool's command line. */
export function parseCommand(argv: readonly string[]): ParsedCommand {
  const [name, ...args] = argv;
  switch (name) {
    case "build": {
      const out = withOutDir(args);
      if (typeof out === "string") return fail(out);
      const targets = targetsOf(out.rest);
      if (typeof targets === "string") return fail(targets);
      return { ok: true, command: { name, outDir: out.outDir, targets } };
    }
    case "reproduce": {
      const targets = targetsOf(args);
      if (typeof targets === "string") return fail(targets);
      return { ok: true, command: { name, targets } };
    }
    case "sbom":
    case "licences":
    case "bundle":
    case "checksums": {
      const out = withOutDir(args);
      if (typeof out === "string") return fail(out);
      if (out.rest.length > 0) return fail(`unexpected argument: ${out.rest[0]}`);
      return { ok: true, command: { name, outDir: out.outDir } };
    }
    case "installer": {
      const from = withDir(args, "--from", DRAFT_DIR);
      if (typeof from === "string") return fail(from);
      const out = withDir(from.rest, "--out", INSTALLERS_DIR);
      if (typeof out === "string") return fail(out);
      const desktop = optionalDir(out.rest, "--desktop");
      if (typeof desktop === "string") return fail(desktop);
      const targets = targetsOf(desktop.rest);
      if (typeof targets === "string") return fail(targets);
      return {
        ok: true,
        command: {
          name,
          fromDir: from.dir,
          outDir: out.dir,
          targets,
          ...(desktop.dir !== undefined && { desktopDir: desktop.dir }),
        },
      };
    }
    case "desktop": {
      const out = withDir(args, "--out", DESKTOP_STAGE_DIR);
      if (typeof out === "string") return fail(out);
      const program = takeOption(out.rest, "--program");
      const once = program.rest.filter((arg) => arg === "--target").length === 1;
      const targets = once ? targetsOf(program.rest) : "";
      const target = typeof targets === "string" ? undefined : targets[0];
      if (program.value === undefined || target === undefined)
        return fail("desktop needs --program <path> and one --target <target>");
      return { ok: true, command: { name, target, program: program.value, outDir: out.dir } };
    }
    case "compare": {
      const [first, second, ...extra] = args;
      if (first === undefined || second === undefined || extra.length > 0) return fail();
      return { ok: true, command: { name, first, second } };
    }
    case "version": {
      const { present, value: tag, rest } = takeOption(args, "--tag");
      if (rest.length > 0 || (present && tag === undefined)) return fail();
      return { ok: true, command: { name, tag } };
    }
    case "prepare":
    case "notes":
      return args.length === 0 ? { ok: true, command: { name } } : fail();
    case "check-pr": {
      const { value: base, rest } = takeOption(args, "--base");
      if (base === undefined || rest.length > 0) return fail("check-pr needs --base <ref>");
      return { ok: true, command: { name, base } };
    }
    default:
      return fail(name === undefined ? "" : `unknown command: ${name}`);
  }
}
