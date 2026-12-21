import { constants, type FileHandle, lstat, open } from "node:fs/promises";
import { aaError, err, fromPromise, ok, type Result } from "@aa/core";
import { MIN_PASSPHRASE_LENGTH } from "@aa/crypto";
import type { Env } from "#src/data-root.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

/** What reading a secret needs from outside: the environment, the prompter and a warning sink. */
export interface SecretDeps {
  readonly env: Env;
  readonly prompter: Prompter;
  readonly warn: (line: string) => void;
}

/** Far above any passphrase: a larger file is not a passphrase file. */
const MAX_PASSPHRASE_FILE_BYTES = 4096;

const readFailed = (cause: unknown) =>
  aaError("USER_NOT_FOUND", "AA_PASSPHRASE_FILE cannot be read", cause);
const NOT_A_FILE = aaError("USER_INVALID_ARGUMENT", "AA_PASSPHRASE_FILE is not a regular file");
const TOO_LARGE = aaError("USER_INVALID_ARGUMENT", "AA_PASSPHRASE_FILE is not a passphrase file");
const NOT_PRIVATE = aaError(
  "SECURITY_REFUSED",
  "AA_PASSPHRASE_FILE must be readable by its owner only (mode 0600)",
);
const NOT_OWNED = aaError(
  "SECURITY_REFUSED",
  "AA_PASSPHRASE_FILE must belong to the user running aa",
);
const EMPTY = aaError("USER_INVALID_ARGUMENT", "The passphrase is empty");
const MISMATCH = aaError("USER_INVALID_ARGUMENT", "The two passphrases do not match");

export const PASSPHRASE_FILE_WARNING =
  "aa: warning: reading the passphrase from AA_PASSPHRASE_FILE; keep that file private and remove it when you are done\n";

/** Group and other permission bits; any of them makes the file readable by someone else. */
const SHARED_BITS = 0o077;
const POSIX = process.platform !== "win32";

/**
 * Opened once, read-only: never through a symlink (`O_NOFOLLOW`) and never waiting on a FIFO
 * (`O_NONBLOCK`), so the checks below are on the very file that is read. Windows has neither flag.
 */
const OPEN_FLAGS = POSIX ? constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK : "r";

/** The file, opened; a symlink is refused as not a regular file (`ELOOP` from `O_NOFOLLOW`). */
async function openPassphraseFile(path: string): Promise<Result<FileHandle>> {
  if (!POSIX) {
    // No O_NOFOLLOW on Windows: refuse a link up front, where creating one needs privileges.
    const link = await fromPromise(lstat(path), readFailed);
    if (!link.ok) return link;
    if (link.value.isSymbolicLink()) return err(NOT_A_FILE);
  }
  return fromPromise(open(path, OPEN_FLAGS), (cause) =>
    (cause as { code?: unknown } | null)?.code === "ELOOP" ? NOT_A_FILE : readFailed(cause),
  );
}

/** The checks on the open handle: a small regular file, ours alone on POSIX. */
async function checkPassphraseHandle(handle: FileHandle): Promise<Result<void>> {
  const stat = await fromPromise(handle.stat(), readFailed);
  if (!stat.ok) return stat;
  if (!stat.value.isFile()) return err(NOT_A_FILE);
  if (stat.value.size > MAX_PASSPHRASE_FILE_BYTES) return err(TOO_LARGE);
  if (!POSIX) return ok(undefined);
  if ((stat.value.mode & SHARED_BITS) !== 0) return err(NOT_PRIVATE);
  return stat.value.uid === process.getuid?.() ? ok(undefined) : err(NOT_OWNED);
}

/** Up to `MAX_PASSPHRASE_FILE_BYTES` + 1 bytes from the handle, as text. */
async function readHandle(handle: FileHandle): Promise<Result<string>> {
  const buffer = new Uint8Array(MAX_PASSPHRASE_FILE_BYTES + 1);
  let length = 0;
  while (length < buffer.byteLength) {
    const read = await fromPromise(handle.read(buffer, length), readFailed);
    if (!read.ok) return read;
    if (read.value.bytesRead === 0) break;
    length += read.value.bytesRead;
  }
  if (length > MAX_PASSPHRASE_FILE_BYTES) return err(TOO_LARGE);
  const text = new TextDecoder().decode(buffer.subarray(0, length));
  buffer.fill(0);
  return ok(text);
}

/**
 * The passphrase from `AA_PASSPHRASE_FILE` (BUILD-SPEC, Key hierarchy: the headless fallback): a
 * regular file of at most 4 KiB, opened once with no symlink followed, and on POSIX owned by the
 * user running `aa` and private to them (Windows has no mode bits; its ACL is the user's to set).
 * Every trailing CR and LF is removed, since editors add them and a passphrase ending in a line
 * break could never be typed at the prompt.
 */
async function readPassphraseFile(path: string): Promise<Result<string>> {
  const handle = await openPassphraseFile(path);
  if (!handle.ok) return handle;
  try {
    const checked = await checkPassphraseHandle(handle.value);
    const text = checked.ok ? await readHandle(handle.value) : checked;
    if (!text.ok) return text;
    const passphrase = text.value.replace(/[\r\n]+$/, "");
    return passphrase === "" ? err(EMPTY) : ok(passphrase);
  } finally {
    await handle.value.close();
  }
}

const NEW_PASSPHRASE_HELP =
  "It protects the engagement's keys. Where the OS keychain works, the keychain unlocks the engagement for you, so you are rarely asked; the passphrase is still needed to destroy it and where there is no keychain. If it is lost, only the recovery code opens the engagement.";

/** The masked prompts that ask for a secret, so a front end can tell which secret each wants. */
export const SECRET_PROMPTS = {
  passphrase: "Passphrase",
  newPassphrase: `New passphrase (at least ${MIN_PASSPHRASE_LENGTH} characters)`,
  repeatPassphrase: "The same passphrase again",
  recoveryCode: "Recovery code",
} as const;

/**
 * The passphrase: from `AA_PASSPHRASE_FILE` when it is set (with a warning on stderr), else asked
 * at the terminal. A new passphrase (`aa init`) is asked twice and must be at least
 * MIN_PASSPHRASE_LENGTH characters; the key hierarchy checks the length again.
 */
export async function readPassphrase(
  deps: SecretDeps,
  purpose: "new" | "unlock",
): Promise<Result<string>> {
  const file = deps.env.AA_PASSPHRASE_FILE;
  if (file !== undefined && file !== "") {
    deps.warn(PASSPHRASE_FILE_WARNING);
    return readPassphraseFile(file);
  }
  if (purpose === "unlock") return deps.prompter.password({ message: SECRET_PROMPTS.passphrase });
  const first = await deps.prompter.password({
    message: SECRET_PROMPTS.newPassphrase,
    help: NEW_PASSPHRASE_HELP,
  });
  if (!first.ok) return first;
  const again = await deps.prompter.password({ message: SECRET_PROMPTS.repeatPassphrase });
  if (!again.ok) return again;
  return again.value === first.value ? first : err(MISMATCH);
}

/** The recovery code, asked at the terminal (masked); it is never read from a file or a flag. */
export const readRecoveryCode = (deps: SecretDeps): Promise<Result<string>> =>
  deps.prompter.password({ message: SECRET_PROMPTS.recoveryCode });
