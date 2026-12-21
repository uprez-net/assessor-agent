import { type Crate, crateComponents, crateDependencies } from "#src/cargo-lock.ts";
import type { Inventory, PackageId, PackageRecord } from "#src/inventory.ts";

/** CycloneDX JSON, spec version 1.6 (https://cyclonedx.org/docs/1.6/json/). */
export const SBOM_SPEC_VERSION = "1.6";
export const SBOM_FILE = "sbom.cdx.json";

/** The product the SBOM describes. */
export interface Product {
  readonly name: string;
  readonly version: string;
}

/**
 * The Bun runtime every binary embeds (`bun build --compile` copies the runtime of the Bun that
 * builds it). It is not in bun.lock, so the SBOM adds it by hand. Bun's licence page: Bun is MIT
 * and statically links JavaScriptCore and WebKit (LGPL-2) and other libraries.
 */
export const runtimePurl = (version: string) =>
  `pkg:github/oven-sh/bun@bun-v${encodeURIComponent(version)}`;

/** The SBOM component of the embedded Bun runtime. */
export function runtimeComponent(version: string): Record<string, unknown> {
  const purl = runtimePurl(version);
  return {
    type: "platform",
    "bom-ref": purl,
    name: "bun",
    version,
    description:
      "Bun runtime embedded in every binary. Bun is MIT licensed and statically links " +
      "JavaScriptCore and WebKit (LGPL-2) and other libraries listed in Bun's licence page.",
    scope: "required",
    licenses: [{ expression: "MIT" }],
    purl,
  };
}

/** Subresource-integrity algorithms: CycloneDX name and digest length in bytes. */
const HASH_ALGORITHMS: Readonly<Record<string, { name: string; bytes: number }>> = {
  sha1: { name: "SHA-1", bytes: 20 },
  sha256: { name: "SHA-256", bytes: 32 },
  sha384: { name: "SHA-384", bytes: 48 },
  sha512: { name: "SHA-512", bytes: 64 },
};

/** The package URL of an npm package (purl spec: the `@` of a scope is percent-encoded). */
export function npmPurl(name: string, version: string): string {
  const path = name.split("/").map(encodeURIComponent).join("/");
  return `pkg:npm/${path}@${encodeURIComponent(version)}`;
}

/** The first hash of an integrity string (`sha512-<base64>`) as a CycloneDX hash, hex encoded. */
export function integrityHash(integrity: string): { alg: string; content: string } | undefined {
  const match = /^(sha\d+)-([A-Za-z0-9+/]+={0,2})$/.exec(integrity.split(/\s+/)[0] ?? "");
  const algorithm = HASH_ALGORITHMS[match?.[1] ?? ""];
  if (match?.[2] === undefined || algorithm === undefined) return undefined;
  const digest = Buffer.from(match[2], "base64");
  if (digest.length !== algorithm.bytes) return undefined;
  return { alg: algorithm.name, content: digest.toString("hex") };
}

const purlOf = (pkg: PackageId) => npmPurl(pkg.name, pkg.version);

function component(pkg: PackageRecord): Record<string, unknown> {
  const purl = purlOf(pkg);
  const slash = pkg.name.startsWith("@") ? pkg.name.indexOf("/") : -1;
  const hash = integrityHash(pkg.integrity);
  return {
    type: "library",
    "bom-ref": purl,
    ...(slash > 0 ? { group: pkg.name.slice(0, slash) } : {}),
    name: slash > 0 ? pkg.name.slice(slash + 1) : pkg.name,
    version: pkg.version,
    // "required": in the binary's run-time closure; "excluded": build and test tooling only.
    scope: pkg.shipped ? "required" : "excluded",
    ...(pkg.licence === undefined ? {} : { licenses: [{ expression: pkg.licence }] }),
    ...(hash === undefined ? {} : { hashes: [hash] }),
    purl,
  };
}

/**
 * A CycloneDX SBOM for the product from its package inventory, the Bun runtime version and the
 * desktop app's Rust crates (optional: only the app carries them), with
 * the dependency graph (product to runtime and direct packages, each package to what it requires).
 * Deterministic: the time stamp is SOURCE_DATE_EPOCH and there is no random serial number, so two
 * builds give the same bytes.
 */
export function buildSbom(
  product: Product,
  runtimeVersion: string,
  timestamp: string,
  inventory: Inventory,
  crates: readonly Crate[] = [],
): Record<string, unknown> {
  const productRef = `${product.name}@${product.version}`;
  const runtimeRef = runtimePurl(runtimeVersion);
  return {
    bomFormat: "CycloneDX",
    specVersion: SBOM_SPEC_VERSION,
    version: 1,
    metadata: {
      timestamp,
      tools: { components: [{ type: "application", name: "@aa/tools-release" }] },
      component: {
        type: "application",
        "bom-ref": productRef,
        name: product.name,
        version: product.version,
      },
    },
    components: [
      runtimeComponent(runtimeVersion),
      ...inventory.packages.map(component),
      ...crateComponents(crates),
    ],
    dependencies: [
      { ref: productRef, dependsOn: [runtimeRef, ...inventory.direct.map(purlOf)] },
      { ref: runtimeRef, dependsOn: [] },
      ...inventory.packages.map((pkg) => ({
        ref: purlOf(pkg),
        dependsOn: pkg.dependsOn.map(purlOf),
      })),
      ...crateDependencies(crates),
    ],
  };
}

/** The SBOM as written to disk: two-space JSON with a final newline. */
export function formatSbom(sbom: Record<string, unknown>): string {
  return `${JSON.stringify(sbom, null, 2)}\n`;
}
