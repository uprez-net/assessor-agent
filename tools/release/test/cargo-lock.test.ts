import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  CARGO_LOCK,
  cargoPurl,
  crateComponents,
  crateDependencies,
  parseCargoLock,
} from "#src/cargo-lock.ts";

const LOCK = `version = 4

[[package]]
name = "app"
version = "0.3.0"
dependencies = [
 "serde",
]

[[package]]
name = "serde"
version = "1.0.230"
source = "registry+https://github.com/rust-lang/crates.io-index"
checksum = "${"a".repeat(64)}"
dependencies = [
 "syn 2.0.1",
]

[[package]]
name = "syn"
version = "2.0.1"
source = "registry+https://github.com/rust-lang/crates.io-index"
checksum = "${"b".repeat(64)}"
`;

describe("the desktop app's crates in the SBOM (SR-3)", () => {
  test("registry crates become optional components with their checksums; the app itself does not", () => {
    const crates = parseCargoLock(LOCK);
    expect(crates.map(cargoPurl)).toEqual(["pkg:cargo/serde@1.0.230", "pkg:cargo/syn@2.0.1"]);
    expect(crateComponents(crates)[0]).toMatchObject({
      scope: "optional",
      hashes: [{ alg: "SHA-256", content: "a".repeat(64) }],
    });
    expect(crateDependencies(crates)[0]).toEqual({
      ref: "pkg:cargo/serde@1.0.230",
      dependsOn: ["pkg:cargo/syn@2.0.1"],
    });
  });
  test("the real lock lists the approved Tauri crates", () => {
    const names = new Set(
      parseCargoLock(readFileSync(CARGO_LOCK, "utf8")).map((crate) => crate.name),
    );
    for (const name of [
      "tauri",
      "tauri-plugin-dialog",
      "tauri-plugin-opener",
      "tauri-plugin-single-instance",
    ])
      expect(names.has(name)).toBe(true);
  });
});
