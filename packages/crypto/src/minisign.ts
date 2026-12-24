import { aaError, err, ok, type Result } from "@aa/core";
import { constantTimeEqual } from "#src/compare.ts";
import { sha256Of } from "#src/digest.ts";
import { SLH_DSA_PUBLIC_KEY_BYTES, SLH_DSA_SIGNATURE_BYTES, verifySlhDsa } from "#src/slh-dsa.ts";

/**
 * Checks a minisign 2 signature file (`SHA256SUMS.minisig`, decision 0014): an untrusted comment
 * line, the signature line, and the trusted comment line, which the signature covers. Only
 * minisign 2's SLH-DSA kind is taken; an Ed25519 one is refused.
 */

const ALGORITHM = "SL";
const KEY_ID_BYTES = 8;
const HEADER_BYTES = ALGORITHM.length + KEY_ID_BYTES;
const UNTRUSTED = "untrusted comment: ";
const TRUSTED = "trusted comment: ";

const encoder = new TextEncoder();
const CONTEXT = encoder.encode("minisign");

const refused = (message: string) => aaError("SECURITY_UPDATE_REFUSED", message);
const BAD_KEY = refused("The minisign public key is malformed");
const BAD_FILE = refused("The release's signature file is malformed");
const OTHER_KEY = refused("The release is signed with a key this version does not know");
const BAD_SIGNATURE = refused("The release's signature does not verify");

interface Signed {
  readonly keyId: Uint8Array;
  readonly body: Uint8Array;
}

/** A base64 line: the algorithm, the key id, then `bytes` bytes of key or signature. */
function lineOf(line: string, bytes: number): Signed | undefined {
  let raw: Uint8Array;
  try {
    raw = Uint8Array.fromBase64(line, { lastChunkHandling: "strict" });
  } catch {
    return undefined;
  }
  const algorithm = String.fromCharCode(...raw.subarray(0, ALGORITHM.length));
  if (raw.length !== HEADER_BYTES + bytes || algorithm !== ALGORITHM) return undefined;
  return { keyId: raw.subarray(ALGORITHM.length, HEADER_BYTES), body: raw.subarray(HEADER_BYTES) };
}

/** The trusted comment of `signature`, once it verifies as `publicKey`'s over `message`. */
export function verifyMinisign(
  publicKey: string,
  message: Uint8Array,
  signature: string,
): Result<string> {
  const key = lineOf(publicKey, SLH_DSA_PUBLIC_KEY_BYTES);
  if (key === undefined) return err(BAD_KEY);
  const [untrusted, encoded, trusted, ...rest] = signature.split(/\r?\n/);
  if (untrusted?.startsWith(UNTRUSTED) !== true || trusted?.startsWith(TRUSTED) !== true) {
    return err(BAD_FILE);
  }
  const signed = lineOf(encoded ?? "", SLH_DSA_SIGNATURE_BYTES);
  if (signed === undefined || rest.some((line) => line !== "")) return err(BAD_FILE);
  if (!constantTimeEqual(signed.keyId, key.keyId)) return err(OTHER_KEY);
  const comment = trusted.slice(TRUSTED.length);
  const digest = sha256Of(message);
  const note = encoder.encode(comment);
  const covered = new Uint8Array(digest.length + note.length);
  covered.set(digest);
  covered.set(note, digest.length);
  return verifySlhDsa(key.body, covered, signed.body, CONTEXT) ? ok(comment) : err(BAD_SIGNATURE);
}
