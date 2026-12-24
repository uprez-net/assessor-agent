import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { signedReleaseOf } from "@aa/core";
import { verifyMinisign } from "@aa/crypto";
import { checksAtStart, updateReport } from "#src/update/check.ts";
import { type CommandInput, installCommand, updateFiles } from "#src/update/command.ts";
import { type Installed, type InstalledInput, installedAs } from "#src/update/installed.ts";
import { RELEASE_PUBLIC_KEY } from "#src/update/release-key.ts";
import { release, signedFile } from "./update-support.ts";

describe("the release key (decision 0014)", () => {
  test("the key in the binary verifies the real v0.6.2 release, and names its version", () => {
    const signature = new TextDecoder().decode(signedFile("0.6.2", "SHA256SUMS.minisig"));
    const sums = signedFile("0.6.2", "SHA256SUMS");
    const verified = verifyMinisign(RELEASE_PUBLIC_KEY, sums, signature);
    expect(verified.ok && signedReleaseOf(verified.value)).toBe("0.6.2");
    sums[0] = (sums[0] ?? 0) ^ 1;
    expect(verifyMinisign(RELEASE_PUBLIC_KEY, sums, signature).ok).toBe(false);
  });

  test("SECURITY.md publishes the same key", () => {
    const security = join(import.meta.dir, "..", "..", "..", "SECURITY.md");
    expect(existsSync(security)).toBe(true);
    expect(readFileSync(security, "utf8")).toContain(RELEASE_PUBLIC_KEY);
  });
});

const at = (input: Partial<InstalledInput>, present: readonly string[] = []) =>
  installedAs({
    execPath: "",
    platform: "linux",
    env: {},
    home: "/home/a",
    exists: (path) => present.includes(path),
    readText: () => undefined,
    query: () => undefined,
    ...input,
  });

describe("how this copy was installed", () => {
  test("macOS: the .pkg's folder, with or without the desktop app", () => {
    const execPath = "/usr/local/assessor-agent/bun-darwin-arm64/aa";
    const pkg = { format: "pkg", target: "bun-darwin-arm64", system: true };
    expect(at({ platform: "darwin", execPath })).toEqual({ ...pkg, desktop: false } as Installed);
    expect(
      at({ platform: "darwin", execPath }, ["/Applications/Assessor Agent.app"])?.desktop,
    ).toBe(true);
  });

  test("Linux: the package manager that owns /opt, or install.sh's two places", () => {
    const opt = { execPath: "/opt/assessor-agent/bun-linux-x64/aa" };
    expect(at(opt, ["/var/lib/dpkg/info/assessor-agent.list"])?.format).toBe("deb");
    const asked: string[] = [];
    const query = (command: readonly string[]) => {
      asked.push(command.join(" "));
      return "assessor-agent";
    };
    expect(at({ ...opt, query }, ["/usr/bin/rpm"])?.format).toBe("rpm");
    expect(asked).toEqual([`/usr/bin/rpm -qf --queryformat %{NAME} ${opt.execPath}`]);
    // An archive unpacked there on a system that has rpm: no package owns it, or another one does.
    expect(at(opt, ["/usr/bin/rpm", "/usr/bin/aa"])).toBeNull();
    expect(at({ ...opt, query: () => "other" }, ["/usr/bin/rpm"])).toBeNull();
    const readText = (path: string) =>
      path === "/lib/apk/db/installed" ? "P:musl\nV:1\n\nP:assessor-agent\n" : undefined;
    expect(at({ ...opt, readText })?.format).toBe("apk");
    expect(at(opt)).toBeNull();
    const user = at({ execPath: "/home/a/.local/lib/assessor-agent/bun-linux-x64/aa" });
    expect(user).toEqual({ format: "sh", target: "bun-linux-x64", system: false, desktop: false });
    const system = "/usr/local/lib/assessor-agent";
    expect(
      at({ execPath: `${system}/bun-linux-x64/aa` }, [`${system}/desktop/assessor-agent-desktop`]),
    ).toEqual({ format: "sh", target: "bun-linux-x64", system: true, desktop: true });
  });

  test("Windows: per user or per machine, whatever the case of the path", () => {
    const env = { LOCALAPPDATA: "C:\\Users\\A\\AppData\\Local", ProgramFiles: "C:\\Program Files" };
    const user = "c:\\users\\a\\appdata\\local\\Programs\\Assessor Agent\\bun-windows-x64\\aa.exe";
    expect(at({ platform: "win32", env, execPath: user })?.system).toBe(false);
    const machine = "C:\\Program Files\\Assessor Agent\\bun-windows-x64\\aa.exe";
    expect(at({ platform: "win32", env, execPath: machine })).toEqual({
      format: "msi",
      target: "bun-windows-x64",
      system: true,
      desktop: false,
    });
  });

  test("an unpacked archive, or aa from source, is no install", () => {
    expect(at({ execPath: "/home/a/Downloads/x/bun-linux-x64/aa" })).toBeNull();
    expect(at({ execPath: "/home/a/.bun/bin/bun" })).toBeNull();
    expect(at({ platform: "win32", execPath: "D:\\x\\bun-windows-x64\\aa.exe" })).toBeNull();
    expect(at({ platform: "darwin", execPath: "/tmp/bun-darwin-x64/aa" })).toBeNull();
  });
});

describe("what a check reports", () => {
  const linux: Installed = { format: "deb", target: "bun-linux-x64", system: true, desktop: true };

  test("every release since this one, newest first, and the size of this install's files", () => {
    const report = updateReport(
      "0.6.0",
      [release("9.9.9"), release("0.6.1"), release("0.6.0"), release("0.5.0")],
      linux,
    );
    expect(report.status).toBe("available");
    expect(report.releases.map((r) => r.version)).toEqual(["9.9.9", "0.6.1"]);
    expect(report.downloadBytes).toBe(2_000);
    expect(report.page).toEndWith("/releases/tag/v9.9.9");
  });

  test("a release whose files are not attached yet waits; one before it can still be installed", () => {
    const bare = release("10.0.0", []);
    expect(updateReport("0.6.0", [bare], linux)).toMatchObject({
      status: "pending",
      latest: "10.0.0",
      downloadBytes: 0,
    });
    const report = updateReport("0.6.0", [bare, release("9.9.9")], linux);
    expect(report).toMatchObject({ status: "available", latest: "9.9.9" });
    expect(report.releases.map((r) => r.version)).toEqual(["9.9.9"]);
  });

  test("nothing newer is current, for a pre-release of a later version too", () => {
    expect(updateReport("9.9.9", [release("9.9.9")], linux).status).toBe("current");
    expect(updateReport("10.0.0-rc.1", [release("9.9.9")], linux)).toMatchObject({
      status: "current",
      latest: null,
      releases: [],
    });
  });

  test("the check at start is on only when AA_UPDATE_CHECK is 1", () => {
    expect(checksAtStart({})).toBe(false);
    expect(checksAtStart({ AA_UPDATE_CHECK: "0" })).toBe(false);
    expect(checksAtStart({ AA_UPDATE_CHECK: "1" })).toBe(true);
  });
});

describe("the installer's command", () => {
  const command = (installed: Partial<Installed>, extra: Partial<CommandInput> = {}) => {
    const full = { format: "sh", target: "bun-x", system: true, desktop: false, ...installed };
    const result = installCommand({
      installed: full as Installed,
      files: ["/u/one", "/u/two"].slice(0, full.desktop && full.format !== "pkg" ? 2 : 1),
      choices: "/u/choices.xml",
      asks: "terminal",
      root: false,
      env: { SystemRoot: "C:\\Windows" },
      exists: () => true,
      ...extra,
    });
    return result.ok ? result.value : result.error.code;
  };

  test("each kind as docs/install.md installs it, with sudo only where every user shares it", () => {
    expect(command({ format: "msi", system: false })).toEqual([
      "C:\\Windows\\System32\\msiexec.exe",
      "/i",
      "/u/one",
      "/passive",
      "/norestart",
    ]);
    expect(command({ format: "msi", desktop: true }).slice(-2)).toEqual([
      "ALLUSERS=1",
      "INSTALLDESKTOP=1",
    ]);
    expect(command({ format: "pkg", desktop: true })).toEqual([
      "/usr/bin/sudo",
      "/usr/sbin/installer",
      "-pkg",
      "/u/one",
      "-applyChoiceChangesXML",
      "/u/choices.xml",
      "-target",
      "/",
    ]);
    expect(command({ format: "deb", desktop: true })).toEqual([
      "/usr/bin/sudo",
      "/usr/bin/apt-get",
      "install",
      "-y",
      "/u/one",
      "/u/two",
    ]);
    expect(command({ format: "rpm" }, { root: true })).toEqual([
      "/usr/bin/dnf",
      "install",
      "-y",
      "/u/one",
    ]);
    expect(command({ format: "apk" }, { exists: (path) => path === "/usr/bin/doas" })).toEqual([
      "/usr/bin/doas",
      "/sbin/apk",
      "add",
      "--allow-untrusted",
      "/u/one",
    ]);
    expect(command({ format: "sh", system: false, desktop: true })).toEqual([
      "/bin/sh",
      "/u/one",
      "--non-interactive",
      "--desktop",
    ]);
  });

  test("from the desktop app the system's own dialog asks for the password", () => {
    const deb = command({ format: "deb" }, { asks: "dialog" });
    expect(deb.slice(0, 2)).toEqual(["/usr/bin/pkexec", "/usr/bin/apt-get"]);
    const pkg: readonly string[] = [command({ format: "pkg" }, { asks: "dialog" })].flat();
    expect(pkg[0]).toBe("/usr/bin/osascript");
    expect(pkg).toContain("do shell script commandLine with administrator privileges");
    expect(pkg.slice(-5)).toEqual(["/usr/sbin/installer", "-pkg", "/u/one", "-target", "/"]);
    // No path is ever part of the script itself.
    expect(pkg.filter((part) => part.includes("/u/"))).toEqual(["/u/one"]);
  });

  test("with no way to become an administrator it says so", () => {
    expect(command({ format: "deb" }, { exists: () => false })).toBe("USER_INVALID_ARGUMENT");
    expect(command({ format: "deb" }, { exists: () => false, asks: "dialog" })).toBe(
      "USER_INVALID_ARGUMENT",
    );
  });

  test("the desktop package comes too only where it is a package of its own", () => {
    const files = (format: Installed["format"]) =>
      updateFiles({ format, target: "bun-linux-x64", system: true, desktop: true }, "1.2.3").length;
    expect([files("deb"), files("rpm"), files("sh"), files("msi"), files("pkg")]).toEqual([
      2, 2, 1, 1, 1,
    ]);
  });
});
