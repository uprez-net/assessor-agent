import { aaError, fromPromise, type RequestSigningPort } from "@aa/core";
import { sha256Of } from "#src/digest.ts";
import { subtle } from "#src/key-material.ts";

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const BAD_KEY = aaError("USER_KEY_REFUSED", "The private key in this key could not be used");

/** The signatures of connector requests (Amendment A8; decision 0015). */
export const requestSigning: RequestSigningPort = {
  sha256: sha256Of,
  hmacSha256: (key, data) =>
    new Uint8Array(new Bun.CryptoHasher("sha256", key).update(data).digest()),
  rs256: (pkcs8, data) =>
    fromPromise(
      (async () => {
        const key = await subtle.importKey("pkcs8", pkcs8, RS256, false, ["sign"]);
        return new Uint8Array(await subtle.sign(RS256, key, data));
      })(),
      () => BAD_KEY,
    ),
};
