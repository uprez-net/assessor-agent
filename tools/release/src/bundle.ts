import { binaryName, TARGETS, type Target } from "@aa/tools-build/targets";
import { LICENCE_REPORT_FILE, licenceTextFile } from "#src/licence-report.ts";
import { SBOM_FILE } from "#src/sbom.ts";
import type { PackageNotices } from "#src/third-party.ts";

/**
 * The offline bundle (P7-T2) is the release folder itself: every target's binary in its own
 * folder, the SBOM, the licence report, the licence texts and notices, and the guides below,
 * all listed in one SHA256SUMS that minisign signs. A person installing copies their platform's
 * folder and SHA256SUMS side by side, which is the layout `aa doctor` checks.
 */

/** A guide in the repo's docs/ and the name it ships under at the top of the bundle. */
export interface BundleDoc {
  readonly source: string;
  readonly target: string;
}

/**
 * The guides every bundle carries. `PROVIDERS.md` covers pointing `aa` at a model server, the
 * refusals a user meets (proxy variables on a corporate machine among them) and the opt-in hosted
 * providers; MODEL-SETUP.md points to it (#128). `INSTALLERS.md` is the download-and-run guide
 * for the installers (P13-T8); `INSTALL.md` stays the guide for archives and air-gapped machines.
 */
export const BUNDLE_DOCS: readonly BundleDoc[] = [
  { source: "docs/offline-install.md", target: "INSTALL.md" },
  { source: "docs/install.md", target: "INSTALLERS.md" },
  { source: "docs/model-setup.md", target: "MODEL-SETUP.md" },
  { source: "docs/providers.md", target: "PROVIDERS.md" },
  { source: "docs/pilot-support.md", target: "SUPPORT.md" },
];

/** Where a target's binary sits in the bundle: `<target>/aa` or `<target>/aa.exe`. */
export const binaryPath = (target: Target): string => `${target}/${binaryName(target)}`;

/**
 * The files the licence report names beside itself (#113): the full text of each licence it
 * lists under Licence texts (`licenceTextsToShip`) and each shipped package's own licence and
 * notice files under `third-party/`.
 */
export const licenceFiles = (
  texts: readonly string[],
  notices: readonly PackageNotices[],
): string[] => [
  ...texts.map(licenceTextFile),
  ...notices.flatMap((entry) => entry.files.map((file) => file.target)),
];

/**
 * The files the build, `sbom` and `licences` steps must have written before `bundle` runs: every
 * target's binary, the SBOM, the licence report and the `licences` files it names.
 */
export const requiredFiles = (
  targets: readonly Target[] = TARGETS,
  licences: readonly string[] = [],
): string[] => [...targets.map(binaryPath), SBOM_FILE, LICENCE_REPORT_FILE, ...licences];

/** The required files a release folder lacks, given every file it holds. */
export const missingFiles = (
  present: readonly string[],
  targets?: readonly Target[],
  licences?: readonly string[],
): string[] => {
  const held = new Set(present);
  return requiredFiles(targets, licences).filter((path) => !held.has(path));
};
