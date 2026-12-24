import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { verifyMinisign } from "#src/minisign.ts";
import { verifySlhDsa } from "#src/slh-dsa.ts";

/**
 * The fixture was signed by minisign 2.0.1's own SLH-DSA code with a throwaway key, so a pass
 * shows this verifier agrees with it; apps/cli/test/update-release.test.ts checks a real release.
 */
const DIR = join(import.meta.dir, "fixtures", "minisign");
const read = (name: string) => readFileSync(join(DIR, name), "utf8");
const KEY = read("key.pub").split("\n")[1] ?? "";
const MESSAGE = new Uint8Array(readFileSync(join(DIR, "message.txt")));
const SIGNATURE = read("message.txt.minisig");
const LINES = SIGNATURE.split("\n");

const refusal = (key: string, message: Uint8Array, signature: string) => {
  const result = verifyMinisign(key, message, signature);
  return result.ok ? "verified" : result.error.message;
};
const withLine = (index: number, line: string) => LINES.with(index, line).join("\n");
const flipped = (bytes: Uint8Array, at: number, bit = 1) => {
  const copy = Uint8Array.from(bytes);
  copy[at] = (copy[at] ?? 0) ^ bit;
  return copy;
};

describe("minisign 2 signatures (SLH-DSA-SHA2-128s)", () => {
  test("minisign's own signature verifies, and gives its trusted comment", () => {
    expect(verifyMinisign(KEY, MESSAGE, SIGNATURE)).toEqual({
      ok: true,
      value: "synthetic comment",
    });
    expect(refusal(KEY, MESSAGE, SIGNATURE.replaceAll("\n", "\r\n"))).toBe("verified");
  });

  test("a changed message or trusted comment does not verify", () => {
    const bad = "The release's signature does not verify";
    expect(refusal(KEY, flipped(MESSAGE, 0), SIGNATURE)).toBe(bad);
    expect(refusal(KEY, MESSAGE, withLine(2, "trusted comment: another comment"))).toBe(bad);
  });

  test("another key is refused, by its id and, with the id copied, by the signature", () => {
    const raw = Uint8Array.fromBase64(KEY);
    expect(refusal(flipped(raw, 2).toBase64(), MESSAGE, SIGNATURE)).toBe(
      "The release is signed with a key this version does not know",
    );
    expect(refusal(flipped(raw, 41).toBase64(), MESSAGE, SIGNATURE)).toBe(
      "The release's signature does not verify",
    );
  });

  test("any flipped bit of the signature is refused", () => {
    const raw = Uint8Array.fromBase64(LINES[1] ?? "");
    fc.assert(
      fc.property(fc.nat(raw.length - 11), fc.nat(7), (at, bit) => {
        const forged = flipped(raw, at + 10, 1 << bit).toBase64();
        expect(refusal(KEY, MESSAGE, withLine(1, forged))).toBe(
          "The release's signature does not verify",
        );
      }),
      { numRuns: 60 },
    );
  });

  test("a malformed key or file is refused, never thrown", () => {
    const file = "The release's signature file is malformed";
    expect(refusal("RWnot-a-key", MESSAGE, SIGNATURE)).toBe("The minisign public key is malformed");
    expect(refusal(KEY, MESSAGE, "")).toBe(file);
    expect(refusal(KEY, MESSAGE, withLine(0, "no comment"))).toBe(file);
    expect(refusal(KEY, MESSAGE, withLine(1, (LINES[1] ?? "").slice(4)))).toBe(file);
    expect(refusal(KEY, MESSAGE, withLine(2, ""))).toBe(file);
    expect(refusal(KEY, MESSAGE, `${SIGNATURE}more\n`)).toBe(file);
    // An Ed25519 minisign file: the algorithm is not SLH-DSA.
    const ed25519 = Uint8Array.fromBase64(LINES[1] ?? "");
    ed25519[1] = 0x64;
    expect(refusal(KEY, MESSAGE, withLine(1, ed25519.toBase64()))).toBe(file);
    fc.assert(
      fc.property(fc.string(), fc.string(), (key, signature) => {
        expect(verifyMinisign(key, MESSAGE, signature).ok).toBe(false);
      }),
    );
  });

  test("lengths are checked before anything is hashed", () => {
    const key = Uint8Array.fromBase64(KEY).subarray(10);
    const signature = Uint8Array.fromBase64(LINES[1] ?? "").subarray(10);
    expect(verifySlhDsa(key.subarray(1), MESSAGE, signature)).toBe(false);
    expect(verifySlhDsa(key, MESSAGE, signature.subarray(1))).toBe(false);
    expect(verifySlhDsa(key, MESSAGE, signature, new Uint8Array(256))).toBe(false);
  });
});
