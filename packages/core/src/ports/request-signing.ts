import type { Result } from "#src/result.ts";

/**
 * What a connector needs to sign a request to a provider (Amendment A8): HMAC-SHA256 for AWS and
 * RS256 for a Google service account. `@aa/crypto` implements it and `apps/cli/src/wiring.ts`
 * injects it, so `@aa/llm` stays free of crypto APIs.
 */
export interface RequestSigningPort {
  sha256(bytes: Uint8Array): Uint8Array;
  hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array;
  /** Signs with an RSA private key given as its PKCS #8 bytes; an error when it is not one. */
  rs256(pkcs8: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Result<Uint8Array>>;
}
