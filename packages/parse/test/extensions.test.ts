import { describe, expect, test } from "bun:test";
import { EVIDENCE_FILE_EXTENSIONS } from "@aa/core";
import { KNOWN_EXTENSIONS, mediaTypeForName } from "#src/index.ts";

/** The desktop picker's filter (#257) lists exactly the extensions the parsers recognise. */
describe("the evidence picker's extensions", () => {
  test("match the parsers' own table", () => {
    expect([...EVIDENCE_FILE_EXTENSIONS].sort()).toEqual([...KNOWN_EXTENSIONS].sort());
    for (const extension of EVIDENCE_FILE_EXTENSIONS)
      expect(mediaTypeForName(`x.${extension}`), extension).toBeDefined();
  });
});
