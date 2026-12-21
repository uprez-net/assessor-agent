import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Target } from "@aa/tools-build/targets";
import {
  DESKTOP_TARGETS,
  desktopComponentPlist,
  infoPlist,
  nfpmDesktopConfig,
} from "#src/installer/desktop.ts";
import { installShHeader } from "#src/installer/install-sh.ts";
import { nfpmConfig, POSTINSTALL } from "#src/installer/linux.ts";
import {
  conclusionHtml,
  distributionXml,
  postinstall,
  setupCommand,
  uninstallScript,
} from "#src/installer/macos.ts";
import { noticeRtf, wixSource } from "#src/installer/wix.ts";

/**
 * Golden files for every generated installer source (P13-T3 to P13-T6). A change to one is a
 * change to what lands on people's machines: update the file below only on purpose
 * (`AA_UPDATE_GOLDEN=1 bun test installer-golden`) and review the diff.
 */
const DIR = join(import.meta.dir, "fixtures", "installer");
const VERSION = "0.2.1";
const EPOCH = 1_766_102_400;
const SHA = "0".repeat(64);
const FILES = [
  "INSTALL.md",
  "LICENCES.md",
  "SHA256SUMS",
  "third-party/alpha/LICENSE",
  "bun-linux-x64/aa",
];

async function golden(name: string, actual: string): Promise<void> {
  const path = join(DIR, `${name}.golden`);
  if (process.env.AA_UPDATE_GOLDEN === "1") await Bun.write(path, actual);
  expect(actual).toBe(await Bun.file(path).text());
}

const linux = (target: Target) =>
  `${JSON.stringify(
    nfpmConfig({
      version: VERSION,
      target,
      epoch: EPOCH,
      stage: "/stage",
      files: FILES.map((path) => path.replace("bun-linux-x64", target)),
      postinstall: "/work/postinstall.sh",
    }),
    null,
    2,
  )}\n`;

describe("Windows (.msi)", () => {
  for (const target of ["bun-windows-x64", "bun-windows-arm64"] as const) {
    test(`WiX source for ${target}`, async () => {
      await golden(`${target}.wxs`, wixSource({ version: VERSION, target }));
    });
  }
  test("the licence dialog's notice", async () => {
    await golden("notice.rtf", noticeRtf({ version: VERSION, target: "bun-windows-x64" }));
  });
});

describe("macOS (.pkg)", () => {
  for (const target of ["bun-darwin-arm64", "bun-darwin-x64"] as const) {
    test(`distribution and post-install script for ${target}`, async () => {
      await golden(`${target}.distribution.xml`, distributionXml({ version: VERSION, target }));
      await golden(`${target}.postinstall`, postinstall({ version: VERSION, target }));
    });
  }
  test("the uninstall script, the setup command and the last page", async () => {
    await golden("macos-uninstall.sh", uninstallScript());
    await golden("macos-setup.command", setupCommand());
    await golden(
      "macos-conclusion.html",
      conclusionHtml({ version: VERSION, target: "bun-darwin-arm64" }),
    );
  });
});

describe("Linux (.deb, .rpm, .apk and install.sh)", () => {
  for (const target of ["bun-linux-x64", "bun-linux-arm64-musl"] as const) {
    test(`nfpm definition for ${target}`, async () => {
      await golden(`${target}.nfpm`, linux(target));
    });
    test(`install.sh for ${target}`, async () => {
      await golden(
        `${target}.install.sh`,
        installShHeader({ version: VERSION, target, payloadSha256: SHA }),
      );
    });
  }
  test("the post-install script of every package", async () => {
    await golden("linux-postinstall.sh", POSTINSTALL);
  });
});

describe("the desktop app option (P14-T16)", () => {
  test(".msi: a Desktop app feature, off unless chosen or INSTALLDESKTOP=1", async () => {
    const wxs = wixSource({ version: VERSION, target: "bun-windows-x64", desktop: true });
    await golden("bun-windows-x64.desktop.wxs", wxs);
    expect(wxs).toContain('Level="1000"');
    expect(wxs).toContain('Condition="INSTALLDESKTOP = 1"');
    expect(wxs).toContain("WixUI_FeatureTree");
  });
  test(".pkg: a Desktop app choice on Customise, off unless chosen", async () => {
    const xml = distributionXml({ version: VERSION, target: "bun-darwin-arm64", desktop: true });
    await golden("bun-darwin-arm64.desktop.distribution.xml", xml);
    expect(xml).toContain('start_selected="false"');
    expect(xml).toContain('customize="allow"');
    await golden("macos-desktop-components.plist", desktopComponentPlist());
    await golden("macos-Info.plist", infoPlist(VERSION));
  });
  test(".deb and .rpm: assessor-agent-desktop depends on the same aa and WebKitGTK", async () => {
    for (const format of ["deb", "rpm"] as const) {
      const config = nfpmDesktopConfig({
        version: VERSION,
        target: "bun-linux-x64",
        epoch: EPOCH,
        format,
        stage: "/stage/desktop",
        files: ["assessor-agent-desktop", "assessor-agent.png"],
        entry: "/work/assessor-agent.desktop",
      });
      await golden(`bun-linux-x64.desktop.${format}.nfpm`, `${JSON.stringify(config, null, 2)}\n`);
      expect(config.depends[0]).toContain(VERSION);
    }
  });
  test("install.sh: asks, default no, or --desktop; adds the menu entry", async () => {
    const script = installShHeader({
      version: VERSION,
      target: "bun-linux-x64",
      payloadSha256: SHA,
      desktop: true,
    });
    await golden("bun-linux-x64.desktop.install.sh", script);
    expect(script).toContain("Install the desktop app too? [y/N]");
    expect(script).toContain("--desktop) desktop=1 ;;");
    expect(
      installShHeader({ version: VERSION, target: "bun-linux-x64", payloadSha256: SHA }),
    ).not.toContain("desktop app");
  });
  test("the app is built for glibc Linux x64, macOS and Windows x64; Alpine never asks", () => {
    expect(DESKTOP_TARGETS).toEqual([
      "bun-linux-x64",
      "bun-darwin-arm64",
      "bun-darwin-x64",
      "bun-windows-x64",
    ]);
    expect(DESKTOP_TARGETS.some((target) => target.endsWith("-musl"))).toBe(false);
  });
});
