import {
  aaError,
  andThen,
  type Connector,
  checkKeyStoreEntry,
  type EngagementId,
  err,
  KeyStoreEntryName,
  type KeyStorePort,
  keychainUnavailable,
  ok,
  type Result,
} from "@aa/core";

/** The keychain service every `aa` secret is stored under. */
export const KEYCHAIN_SERVICE = "com.assessor-agent";

/** The part of `Bun.secrets` the adapter uses; tests pass a fake so they never reach the OS. */
export type SecretsApi = Pick<typeof Bun.secrets, "get" | "set" | "delete">;

/** `Bun.secrets` tags every failure of the OS keychain with a code of this prefix. */
const PLATFORM_ERROR_PREFIX = "ERR_SECRETS_";

const isPlatformError = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  typeof error.code === "string" &&
  error.code.startsWith(PLATFORM_ERROR_PREFIX);

/**
 * Settles one keychain call. A platform failure (`ERR_SECRETS_*`: no libsecret on headless Linux,
 * a locked or refused keychain) becomes INTERNAL_KEYCHAIN_UNAVAILABLE, with the platform error
 * kept as the non-enumerable cause, so `aa doctor` can tell the cases apart (P0-T5). Anything
 * else (a bad argument, a bug) is thrown on, so it is never mistaken for a headless machine.
 */
async function call<T>(check: Result<void>, action: () => Promise<T>): Promise<Result<T>> {
  if (!check.ok) return check;
  try {
    return ok(await action());
  } catch (error) {
    if (isPlatformError(error)) return err(keychainUnavailable(error));
    throw error;
  }
}

/** The most bytes Credential Manager holds in one entry (CRED_MAX_CREDENTIAL_BLOB_SIZE). */
const WINDOWS_MAX_BYTES = 2560;
const TOO_LONG = aaError(
  "USER_INVALID_ARGUMENT",
  "This key is too long for the Windows keychain. Put it in an environment variable instead",
);

const checkLength = (value: string, platform: string): Result<void> =>
  platform === "win32" && new TextEncoder().encode(value).byteLength > WINDOWS_MAX_BYTES
    ? err(TOO_LONG)
    : ok(undefined);

/**
 * The OS keychain through `Bun.secrets`: Keychain on macOS, Credential Manager on Windows
 * (`persist: "local"`, so a secret never roams to other machines; Platform matrix), libsecret on
 * Linux desktops. Wired only in `apps/cli`; everything else takes a `KeyStorePort`.
 */
export function bunKeyStore(
  service: string = KEYCHAIN_SERVICE,
  secrets: SecretsApi = Bun.secrets,
  platform: string = process.platform,
): KeyStorePort {
  return {
    get: (name) => call(checkKeyStoreEntry(name), () => secrets.get({ service, name })),
    set: (name, value) =>
      call(
        andThen(checkKeyStoreEntry(name, value), () => checkLength(value, platform)),
        () => secrets.set({ service, name, value, persist: "local" }),
      ),
    delete: (name) => call(checkKeyStoreEntry(name), () => secrets.delete({ service, name })),
  };
}

/** The keychain entry that holds an engagement's KEK. */
export const kekEntryName = (engagementId: EngagementId): KeyStoreEntryName =>
  KeyStoreEntryName.parse(`engagement/${engagementId}/kek`);

/**
 * The keychain entry that pins an engagement's audit public key (base64) for `aa audit verify`:
 * a copy outside the data folder, which someone who can rewrite the folder cannot change.
 */
export const auditKeyPinEntryName = (engagementId: EngagementId): KeyStoreEntryName =>
  KeyStoreEntryName.parse(`engagement/${engagementId}/audit-public-key`);

/** The keychain entry that holds the key an engagement's connector signs in with (Amendment A8). */
export const connectorKeyEntryName = (
  engagementId: EngagementId,
  connector: Connector,
): KeyStoreEntryName =>
  KeyStoreEntryName.parse(`engagement/${engagementId}/connector/${connector}`);
