import { DESKTOP_DIR, DISPLAY_NAME, HOMEPAGE, platformOf, WINDOWS_FOLDER } from "@aa/core";
import type { Target } from "@aa/tools-build/targets";
import { binaryInRoot, PUBLISHER, UNSIGNED_NOTE } from "#src/installer/layout.ts";

/** What the `.msi` is made from. */
export interface MsiInput {
  readonly version: string;
  readonly target: Target;
  /** True when the desktop app is offered as a feature (P14-T16). */
  readonly desktop?: boolean;
}

/**
 * The UpgradeCode of each architecture's product: fixed for ever, so a newer `.msi` finds and
 * replaces the installed one (a major upgrade). Never change these.
 */
const UPGRADE_CODES: Partial<Record<Target, string>> = {
  "bun-windows-x64": "D55609E9-344D-461D-872A-6E4E5C9D4E8C",
  "bun-windows-arm64": "1C28A6BD-D7E7-4BA1-AF06-175007D704B6",
};

/** WiX's `-arch` value for the target. */
export const wixArch = (target: Target): "x64" | "arm64" =>
  target === "bun-windows-arm64" ? "arm64" : "x64";

/** The file the licence dialog shows, written beside the WiX source. */
export const NOTICE_RTF = "notice.rtf";
/** The bind path that names the staged payload folder (`-bindpath payload=<folder>`). */
export const PAYLOAD_BINDPATH = "payload";
/** The bind path that names the staged desktop app folder (`-bindpath desktop=<folder>`). */
export const DESKTOP_BINDPATH = "desktop";
const REGISTRY_KEY = `Software\\${PUBLISHER}\\${DISPLAY_NAME}`;

/** A registry value that marks a component as installed (its key path). */
const marker = (root: string, name: string) =>
  `<RegistryValue Root="${root}" Key="${REGISTRY_KEY}" Name="${name}" Type="integer" Value="1" KeyPath="yes" />`;

/** The PATH entry for one scope; `Permanent="no"` takes it out again on uninstall. */
const pathComponent = (id: string, condition: string, system: boolean, root: string) => [
  `      <Component Id="${id}" Directory="INSTALLFOLDER" Condition="${condition}">`,
  `        <Environment Id="${id}" Name="PATH" Value="[BINFOLDER]" Part="last" Action="set" System="${system ? "yes" : "no"}" Permanent="no" />`,
  `        ${marker(root, id)}`,
  "      </Component>",
];

/**
 * The "Desktop app" feature (P14-T16): off unless chosen on the feature page or with
 * `INSTALLDESKTOP=1`; the app in `desktop\` inside the install folder (it runs the `aa` above it)
 * and its own Start menu entry. WebView2 ships with Windows 11 and current Windows 10; the app
 * says so if it is missing.
 */
const desktopFeature = (): string[] => [
  '    <Feature Id="Desktop" Title="Desktop app" Description="The Assessor Agent desktop app, over the same aa." Level="1000" AllowAbsent="yes">',
  '      <Level Value="1" Condition="INSTALLDESKTOP = 1" />',
  `      <Files Directory="DESKTOPFOLDER" Include="!(bindpath.${DESKTOP_BINDPATH})\\**" />`,
  '      <Component Id="DesktopShortcut" Directory="ProgramMenuFolder">',
  `        <Shortcut Id="DesktopShortcut" Name="${DISPLAY_NAME} (desktop app)" Description="Open the ${DISPLAY_NAME} desktop app" Target="[DESKTOPFOLDER]${DISPLAY_NAME}.exe" WorkingDirectory="DESKTOPFOLDER" />`,
  `        ${marker("HKMU", "DesktopShortcut")}`,
  "      </Component>",
  "    </Feature>",
];

/**
 * The WiX v5 source of the `.msi` (decision 0009). Per user by default with no admin rights
 * (`%LOCALAPPDATA%\Programs\Assessor Agent`), per machine with `ALLUSERS=1`
 * (`%ProgramFiles%\Assessor Agent`). It installs the bundle's tree, adds the binary's folder to
 * the user's or the machine's PATH, adds a Start menu shortcut, and its last dialog offers to run
 * `aa setup` as the logged-in user. A newer `.msi` replaces an older one; settings and
 * engagements live elsewhere and are never touched.
 */
export function wixSource(input: MsiInput): string {
  const upgradeCode = UPGRADE_CODES[input.target];
  if (upgradeCode === undefined) throw new Error(`no .msi for ${input.target}`);
  const binary = binaryInRoot(input.target).split("/");
  const exe = binary[1] ?? "aa.exe";
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<!-- ${DISPLAY_NAME} ${input.version} for ${platformOf(input.target)}. Made by tools/release (decision 0009); do not edit. -->`,
    '<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs" xmlns:ui="http://wixtoolset.org/schemas/v4/wxs/ui">',
    `  <Package Name="${DISPLAY_NAME}" Manufacturer="${PUBLISHER}" Version="${input.version}" UpgradeCode="${upgradeCode}" Scope="perUserOrMachine" Language="1033" Compressed="yes">`,
    `    <MajorUpgrade AllowSameVersionUpgrades="yes" DowngradeErrorMessage="A newer version of ${DISPLAY_NAME} is already installed." />`,
    '    <MediaTemplate EmbedCab="yes" />',
    `    <Property Id="ARPURLINFOABOUT" Value="${HOMEPAGE}" />`,
    `    <Property Id="WIXUI_EXITDIALOGOPTIONALCHECKBOXTEXT" Value="Run setup now (aa setup)" />`,
    '    <Property Id="WIXUI_EXITDIALOGOPTIONALCHECKBOX" Value="1" />',
    `    <WixVariable Id="WixUILicenseRtf" Value="${NOTICE_RTF}" />`,
    `    <ui:WixUI Id="${input.desktop === true ? "WixUI_FeatureTree" : "WixUI_Minimal"}" />`,
    "    <UI>",
    '      <Publish Dialog="ExitDialog" Control="Finish" Event="DoAction" Value="RunSetup" Condition="WIXUI_EXITDIALOGOPTIONALCHECKBOX = 1 AND NOT Installed" />',
    "    </UI>",
    `    <CustomAction Id="RunSetup" Directory="BINFOLDER" ExeCommand="&quot;[BINFOLDER]${exe}&quot; setup" Execute="immediate" Impersonate="yes" Return="asyncNoWait" />`,
    '    <StandardDirectory Id="ProgramFiles6432Folder">',
    `      <Directory Id="INSTALLFOLDER" Name="${WINDOWS_FOLDER}">`,
    `        <Directory Id="BINFOLDER" Name="${binary[0]}" />`,
    ...(input.desktop === true
      ? [`        <Directory Id="DESKTOPFOLDER" Name="${DESKTOP_DIR}" />`]
      : []),
    "      </Directory>",
    "    </StandardDirectory>",
    `    <Feature Id="Main" Title="${DISPLAY_NAME}">`,
    `      <Files Directory="INSTALLFOLDER" Include="!(bindpath.${PAYLOAD_BINDPATH})\\**" />`,
    ...pathComponent("PathPerUser", "NOT (ALLUSERS = 1)", false, "HKCU"),
    ...pathComponent("PathPerMachine", "ALLUSERS = 1", true, "HKLM"),
    '      <Component Id="StartMenuShortcut" Directory="ProgramMenuFolder">',
    `        <Shortcut Id="StartMenuShortcut" Name="${DISPLAY_NAME}" Description="Open aa, the ${DISPLAY_NAME} app" Target="[BINFOLDER]${exe}" WorkingDirectory="BINFOLDER" />`,
    `        ${marker("HKMU", "StartMenuShortcut")}`,
    "      </Component>",
    "    </Feature>",
    ...(input.desktop === true ? desktopFeature() : []),
    "  </Package>",
    "</Wix>",
    "",
  ].join("\n");
}

/** Text for RTF: its control characters escaped and anything past ASCII as `\uN?`. */
const rtfText = (text: string): string =>
  [...text]
    .map((char) => {
      if (char === "\\" || char === "{" || char === "}") return `\\${char}`;
      const code = char.codePointAt(0) ?? 0;
      return code < 128 ? char : `\\u${code > 32767 ? code - 65536 : code}?`;
    })
    .join("");

/**
 * The page the licence dialog shows: what is being installed, where its licences are, that
 * what it contacts, and that the installer is not signed yet.
 */
export function noticeRtf(input: MsiInput): string {
  const lines = [
    `${DISPLAY_NAME} ${input.version} (${platformOf(input.target)})`,
    "",
    `${DISPLAY_NAME} runs on this computer only: it has no telemetry, and it contacts only the model server you choose and, for the update checks you ask for or turn on, GitHub. Your settings and engagements are kept when you upgrade or uninstall.`,
    "",
    "The third-party software it includes and the licences each comes under are listed in LICENCES.md in the install folder; the full licence texts are in the LICENCE-*.txt files and the third-party folder beside it.",
    "",
    UNSIGNED_NOTE,
    "",
    "When it finishes, aa setup checks the model server, the OS keychain and the installation.",
  ];
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Segoe UI;}}\\f0\\fs18 ${lines.map(rtfText).join("\\par\n")}\\par}\n`;
}
