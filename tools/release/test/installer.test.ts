import { describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DESKTOP_CHOICES_XML, installerFile } from "@aa/core";
import { REPO_ROOT } from "@aa/tools-build/run";
import { TARGETS } from "@aa/tools-build/targets";
import fc from "fast-check";
import { installShHeader } from "#src/installer/install-sh.ts";
import { foldersOf, formatsOf, modeOf, payloadPaths } from "#src/installer/layout.ts";
import { gzipStable, splitPath, type TarFile, tarOf } from "#src/installer/tar.ts";

const POSIX = process.platform !== "win32";
const text = (value: string) => new TextEncoder().encode(value);

describe("installer layout (decision 0009)", () => {
  test("every target has an installer, named for its platform", () => {
    for (const target of TARGETS) expect(formatsOf(target).length).toBeGreaterThan(0);
    expect(formatsOf("bun-windows-arm64")).toEqual(["msi"]);
    expect(formatsOf("bun-darwin-x64")).toEqual(["pkg"]);
    expect(formatsOf("bun-linux-x64")).toEqual(["deb", "rpm", "sh"]);
    expect(formatsOf("bun-linux-arm64-musl")).toEqual(["apk", "sh"]);
    expect(installerFile("0.2.1", "bun-windows-x64", "msi")).toBe(
      "assessor-agent-0.2.1-windows-x64.msi",
    );
    expect(installerFile("0.2.1", "bun-linux-x64-musl", "sh")).toBe(
      "assessor-agent-0.2.1-linux-x64-musl-install.sh",
    );
  });

  test("the payload is the target's archive: its folder and the shared files only", () => {
    const release = [
      "INSTALL.md",
      "SHA256SUMS",
      "SHA256SUMS.reproducible",
      "assessor-agent-0.2.1-windows-x64.msi",
      "bun-linux-x64/aa",
      "bun-linux-x64-musl/aa",
      "bun-windows-x64/aa.exe",
      "third-party/alpha/LICENSE",
    ];
    expect(payloadPaths(release, "bun-linux-x64")).toEqual([
      "INSTALL.md",
      "SHA256SUMS",
      "SHA256SUMS.reproducible",
      "bun-linux-x64/aa",
      "third-party/alpha/LICENSE",
    ]);
  });

  test("aa update asks for the desktop app in a .pkg as the documented choices file does", () => {
    const file = readFileSync(join(REPO_ROOT, "tools/release/macos/desktop-choices.xml"), "utf8");
    const body = (xml: string) => xml.slice(xml.indexOf("<!DOCTYPE"));
    expect(body(DESKTOP_CHOICES_XML)).toBe(body(file));
  });

  test("only the binary and scripts are executable", () => {
    expect(modeOf("bun-linux-x64/aa", "bun-linux-x64")).toBe(0o755);
    expect(modeOf("bun-windows-x64/aa.exe", "bun-windows-x64")).toBe(0o755);
    expect(modeOf("uninstall.sh", "bun-darwin-arm64")).toBe(0o755);
    expect(modeOf("INSTALL.md", "bun-linux-x64")).toBe(0o644);
    expect(foldersOf(["a/b/c", "a/d", "e"])).toEqual(["a", "a/b"]);
  });
});

describe("the install.sh payload (reproducible tar.gz)", () => {
  const files: TarFile[] = [
    { path: "bun-linux-x64/aa", mode: 0o755, data: text("#!/bin/sh\necho aa\n") },
    { path: "SHA256SUMS", mode: 0o644, data: text("sums\n") },
  ];

  test("the same files and epoch give the same bytes, whatever their order", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.integer({ min: 0, max: 2 ** 33 }), (reverse, epoch) => {
        const ordered = reverse ? [...files].reverse() : files;
        const first = gzipStable(tarOf(ordered, epoch));
        const second = gzipStable(tarOf(files, epoch));
        expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
        expect([...first.slice(4, 8)]).toEqual([0, 0, 0, 0]);
      }),
      { numRuns: 25 },
    );
  });

  test("a long path is split over the prefix and name fields, or refused", () => {
    const long = `${"d".repeat(120)}/${"f".repeat(90)}`;
    expect(splitPath(long)).toEqual({ prefix: "d".repeat(120), name: "f".repeat(90) });
    expect(() => splitPath("x".repeat(300))).toThrow("path too long");
    const tar = tarOf([{ path: long, mode: 0o644, data: text("x") }], 0);
    expect(tar.length % 512).toBe(0);
  });
});

/** Writes an install.sh for a fake `aa` and returns its path and the folder it lives in. */
async function makeInstaller(
  tamper: boolean,
  desktop = false,
): Promise<{ dir: string; script: string }> {
  const dir = mkdtempSync(join(tmpdir(), "aa-install-sh-"));
  const app = [
    { path: "desktop/assessor-agent-desktop", mode: 0o755, data: text("#!/bin/sh\n") },
    { path: "desktop/assessor-agent.png", mode: 0o644, data: text("png") },
  ];
  const payload = gzipStable(
    tarOf(
      [
        { path: "bun-linux-x64/aa", mode: 0o755, data: text("#!/bin/sh\necho 'aa 0.2.1'\n") },
        { path: "SHA256SUMS", mode: 0o644, data: text("sums\n") },
        ...(desktop ? app : []),
      ],
      1_766_102_400,
    ),
  );
  const sha = new Bun.CryptoHasher("sha256").update(payload).digest("hex");
  const header = installShHeader({
    version: "0.2.1",
    target: "bun-linux-x64",
    payloadSha256: sha,
    desktop,
  });
  if (tamper) payload[payload.length - 12] = (payload[payload.length - 12] ?? 0) ^ 0xff;
  const script = join(dir, "install.sh");
  await Bun.write(script, Buffer.concat([Buffer.from(header), payload]));
  return { dir, script };
}

const runScript = (script: string, home: string, ...args: string[]) =>
  Bun.spawnSync(["sh", script, ...args], {
    env: { HOME: home, PATH: process.env.PATH ?? "/usr/bin:/bin" },
    stdin: "ignore",
  });

describe.skipIf(!POSIX)("install.sh on a POSIX shell", () => {
  test("installs to ~/.local with no root, upgrades in place and uninstalls cleanly", async () => {
    const { dir, script } = await makeInstaller(false);
    try {
      const home = join(dir, "home");
      const settings = join(home, ".local", "share", "assessor-agent", "keep");
      await Bun.write(settings, "the user's settings");
      const installed = runScript(script, home, "--non-interactive");
      expect(installed.exitCode).toBe(0);
      const link = join(home, ".local", "bin", "aa");
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(readlinkSync(link)).toBe(join(home, ".local/lib/assessor-agent/bun-linux-x64/aa"));
      expect(new TextDecoder().decode(Bun.spawnSync([link]).stdout)).toBe("aa 0.2.1\n");
      expect(runScript(script, home, "--non-interactive").exitCode).toBe(0);
      expect(runScript(script, home, "--uninstall").exitCode).toBe(0);
      expect(existsSync(link)).toBe(false);
      expect(existsSync(join(home, ".local", "lib", "assessor-agent"))).toBe(false);
      expect(await Bun.file(settings).text()).toBe("the user's settings");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a tampered payload is refused and nothing is installed", async () => {
    const { dir, script } = await makeInstaller(true);
    try {
      const home = join(dir, "home");
      const result = runScript(script, home, "--non-interactive");
      expect(result.exitCode).toBe(1);
      expect(new TextDecoder().decode(result.stderr)).toContain("does not match its SHA-256");
      expect(existsSync(join(home, ".local", "lib", "assessor-agent"))).toBe(false);
      expect(existsSync(join(home, ".local", "bin", "aa"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the desktop app is installed only when chosen, with its menu entry, and uninstalled", async () => {
    const { dir, script } = await makeInstaller(false, true);
    try {
      const home = join(dir, "home");
      const root = join(home, ".local", "lib", "assessor-agent");
      const entry = join(home, ".local", "share", "applications", "assessor-agent.desktop");
      expect(runScript(script, home, "--non-interactive").exitCode).toBe(0);
      expect(existsSync(join(root, "desktop"))).toBe(false);
      expect(existsSync(entry)).toBe(false);
      expect(runScript(script, home, "--non-interactive", "--desktop").exitCode).toBe(0);
      expect(existsSync(join(root, "desktop", "assessor-agent-desktop"))).toBe(true);
      expect(await Bun.file(entry).text()).toContain(
        `Exec="${join(root, "desktop", "assessor-agent-desktop")}"`,
      );
      expect(runScript(script, home, "--uninstall").exitCode).toBe(0);
      expect(existsSync(entry)).toBe(false);
      expect(existsSync(root)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("an unknown option is refused before anything happens", async () => {
    const { dir, script } = await makeInstaller(false);
    try {
      expect(runScript(script, join(dir, "home"), "--everything").exitCode).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
