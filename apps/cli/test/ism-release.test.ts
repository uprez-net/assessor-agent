import { describe, expect, test } from "bun:test";
import { bundledAssets } from "@aa/assets";
import {
  bundledVersions,
  controlsFor,
  ISM_PROP_NAMESPACE,
  type IsmSnapshot,
  loadSnapshot,
} from "@aa/controls";
import { Classification, IsmSnapshotManifest, IsmVersion } from "@aa/core";
import { sha256Digest } from "@aa/crypto";

/**
 * ASD's ISM OSCAL releases as bundled (#84, #225): each read from the embedded files with the real
 * SHA-256, and checked against the raw OSCAL, so the loader's reading of ASD's format is
 * confirmed on the real catalogue and profiles, not only on the synthetic fixtures.
 */
interface Release {
  readonly version: string;
  /** Controls in the catalogue, ASD's cyber security principles left out. */
  readonly controls: number;
  readonly counts: Readonly<Record<Classification, number>>;
  /** ASD's own props on controls. December 2026 dropped the Essential Eight markings. */
  readonly props: readonly string[];
}
const RELEASES: readonly Release[] = [
  {
    version: "2026.09.4",
    controls: 1143,
    counts: { NC: 1017, OS: 1028, P: 1028, S: 1092, TS: 1101 },
    props: ["applicability", "essential-eight-applicability", "revision", "updated"],
  },
  {
    version: "2026.12.18",
    controls: 1179,
    counts: { NC: 1053, OS: 1064, P: 1064, S: 1128, TS: 1137 },
    props: ["applicability", "revision", "updated"],
  },
];
const source = { assets: bundledAssets, digest: sha256Digest };

const text = (folder: string, file: string): string => {
  const read = bundledAssets.read(`${folder}/${file}`);
  if (!read.ok) throw new Error(read.error.message);
  return read.value;
};
function loaded(version: string): IsmSnapshot {
  const result = loadSnapshot(source, IsmVersion.parse(version));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Every id a baseline profile selects, straight from its JSON. */
function profileIds(
  folder: string,
  manifest: IsmSnapshotManifest,
  classification: Classification,
): string[] {
  const { profile } = JSON.parse(text(folder, manifest.baselines[classification].file));
  return profile.imports.flatMap((imported: { "include-controls": { "with-ids": string[] }[] }) =>
    imported["include-controls"].flatMap((include) => include["with-ids"]),
  );
}

interface RawNode {
  id?: string;
  props?: { name: string; ns?: string }[];
  parts?: { name: string }[];
  controls?: RawNode[];
  groups?: RawNode[];
}

function* walk(
  groups: readonly RawNode[],
): Generator<{ kind: "group" | "control"; node: RawNode }> {
  for (const group of groups) {
    yield { kind: "group", node: group };
    for (const control of group.controls ?? []) yield { kind: "control", node: control };
    yield* walk(group.groups ?? []);
  }
}

describe("the bundled ISM releases", () => {
  test("are ASD's releases 2026.09.4 and 2026.12.18, oldest first", () => {
    expect(bundledVersions(bundledAssets)).toEqual({
      ok: true,
      value: RELEASES.map((release) => release.version),
    });
  });

  test("a control reads as ASD publishes it, with its topic's overview as guidance", () => {
    const control = loaded("2026.09.4").controls.find((c) => c.ismId === "ISM-1173");
    expect(control).toMatchObject({
      revision: 5,
      updated: "Sep-26",
      applicability: ["NC", "OS", "P", "S", "TS"],
      essentialEight: ["ML2", "ML3"],
      family: "Guidelines for system access",
      section: "Identity and access management",
      topic: "Multi-factor authentication",
    });
    expect(control?.statement).toStartWith("Multi-factor authentication is used");
    expect(control?.guidance).toStartWith("Multi-factor authentication uses two or more");
  });

  test("December 2026 has the controls ASD's change list adds, and none it rescinds", () => {
    const ids = new Set(loaded("2026.12.18").controls.map((c) => c.ismId));
    for (const added of ["ISM-2168", "ISM-2209", "ISM-2233"]) expect(ids.has(added)).toBe(true);
    for (const gone of ["ISM-1870", "ISM-1690", "ISM-1989"]) expect(ids.has(gone)).toBe(false);
    const password = loaded("2026.12.18").controls.find((c) => c.ismId === "ISM-1559");
    expect(password).toMatchObject({ updated: "Dec-26", applicability: ["NC", "OS", "P"] });
  });
});

describe.each(RELEASES)("the bundled ISM release $version", (release) => {
  const folder = `ism/${release.version}`;
  const manifest = IsmSnapshotManifest.parse(JSON.parse(text(folder, "snapshot.json")));

  test("records its source, licence and attribution", () => {
    expect(manifest).toMatchObject({
      version: release.version,
      title: "Information security manual",
      source: `https://github.com/AustralianCyberSecurityCentre/ism-oscal/releases/tag/v${release.version}`,
      licence: "CC-BY-4.0",
    });
    expect(manifest.attribution).toContain("Commonwealth of Australia");
    expect(manifest.attribution).toContain("Creative Commons Attribution 4.0");
    const catalog = JSON.parse(text(folder, manifest.catalog.file)).catalog;
    expect(catalog.metadata.version).toBe(release.version);
  });

  test("every file matches its pinned SHA-256 and loads", () => {
    for (const pinned of [manifest.catalog, ...Object.values(manifest.baselines)]) {
      const bytes = bundledAssets.readBytes(`${folder}/${pinned.file}`);
      expect(bytes.ok && sha256Digest.sha256(bytes.value)).toBe(pinned.sha256);
    }
    expect(loaded(release.version).controls).toHaveLength(release.controls);
  });

  test("golden per-classification counts, taken straight from the real profiles", () => {
    const snapshot = loaded(release.version);
    const counts = Object.fromEntries(
      Classification.options.map((c) => [c, controlsFor(snapshot, c).length]),
    );
    expect(counts).toEqual(release.counts);
    for (const classification of Classification.options) {
      const ids = profileIds(folder, manifest, classification);
      const controls = ids.filter((id) => !id.startsWith("ism-principle-"));
      // Every profile also lists ASD's 49 cyber security principles, which are not controls.
      expect(ids.length - controls.length).toBe(49);
      expect(counts[classification]).toBe(controls.length);
    }
  });

  test("the OSCAL prop and part names and the prop namespace are the ones the loader reads", () => {
    const catalog = JSON.parse(text(folder, manifest.catalog.file)).catalog;
    const ismProps = new Set<string>();
    const controlParts = new Set<string>();
    const groupParts = new Set<string>();
    for (const { kind, node } of walk(catalog.groups)) {
      for (const prop of node.props ?? []) {
        if (prop.ns !== undefined) {
          expect(prop.ns).toBe(ISM_PROP_NAMESPACE);
          ismProps.add(prop.name);
        }
      }
      for (const part of node.parts ?? []) {
        (kind === "control" ? controlParts : groupParts).add(part.name);
      }
    }
    expect([...ismProps].sort()).toEqual([...release.props]);
    expect([...controlParts]).toEqual(["statement"]);
    expect([...groupParts]).toEqual(["overview"]);
  });
});
