import { expect, test } from "bun:test";
import { requestSigning } from "#src/index.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

test("HMAC-SHA256 known answer (RFC 4231, test case 2)", () => {
  const mac = requestSigning.hmacSha256(encode("Jefe"), encode("what do ya want for nothing?"));
  expect(mac.toHex()).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
});

test("RS256 signs with a PKCS #8 key, and refuses anything else", async () => {
  const { subtle } = globalThis.crypto;
  const pair = await subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", pair.privateKey));
  const data = encode("header.claims");
  const signed = await requestSigning.rs256(pkcs8, data);
  if (!signed.ok) throw signed.error;
  const signature = new Uint8Array(signed.value);
  expect(await subtle.verify(RS256, pair.publicKey, signature, data)).toBe(true);

  const refused = await requestSigning.rs256(encode("not a key"), data);
  expect(refused.ok ? "" : refused.error.code).toBe("USER_KEY_REFUSED");
});
