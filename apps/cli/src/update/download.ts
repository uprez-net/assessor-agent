import { type FileHandle, mkdir, open, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  aaError,
  DESKTOP_CHOICES_XML,
  err,
  fromPromise,
  KiB,
  MB,
  ok,
  parseSums,
  type ReleaseSource,
  type Result,
  SUMS_FILE,
  signedReleaseOf,
} from "@aa/core";
import { sha256, verifyMinisign } from "@aa/crypto";
import { SIGNATURE_FILE } from "#src/update/check.ts";
import { updateFiles } from "#src/update/command.ts";
import type { Installed } from "#src/update/installed.ts";

/** Where a verified installer waits, under the data root; emptied before and after each update. */
const UPDATES_DIR = "updates";
const CHOICES_FILE = "desktop-choices.xml";

const MAX_SUMS_BYTES = 1024 * KiB;
const MAX_SIGNATURE_BYTES = 64 * KiB;
/** Several times today's largest installer, so a wrong file cannot fill the disk. */
const MAX_INSTALLER_BYTES = 500 * MB;

const refused = (message: string) => aaError("SECURITY_UPDATE_REFUSED", message);
const BAD_SUMS = refused("The release's checksums file is malformed");
const OTHER_VERSION = refused("The release's signature is for another version");
const NOT_LISTED = refused("The release's signed checksums do not list this installer");
const CHANGED = refused("The download does not match the release's signed checksums");
const NOT_WRITTEN = aaError(
  "INTERNAL_IO",
  "The update could not be saved in the data folder; check that the disk has room",
);

export interface UpdateDownload {
  readonly releases: ReleaseSource;
  /** The minisign public key a release must be signed with. */
  readonly publicKey: string;
  readonly version: string;
  readonly installed: Installed;
  readonly dataRoot: string;
  readonly signal?: AbortSignal | undefined;
  readonly onBytes?: ((received: number) => void) | undefined;
}

/** A verified update, ready to install. */
export interface ReadyUpdate {
  readonly version: string;
  readonly installed: Installed;
  readonly files: readonly string[];
  readonly choices: string;
}

export const updatesDir = (dataRoot: string): string => join(dataRoot, UPDATES_DIR);

/** Removes every downloaded installer. Housekeeping: a file still in use is left for next time. */
export const clearUpdates = async (dataRoot: string): Promise<void> => {
  await rm(updatesDir(dataRoot), { recursive: true, force: true }).catch(() => undefined);
};

/** A small file of the release, in memory. */
async function smallFile(from: UpdateDownload, file: string, maxBytes: number) {
  const chunks: Uint8Array[] = [];
  const { releases, version, signal } = from;
  const write = (chunk: Uint8Array) => void chunks.push(Uint8Array.from(chunk));
  const fetched = await releases.download({ version, file, maxBytes, signal, write });
  return fetched.ok ? ok(new Uint8Array(Buffer.concat(chunks))) : fetched;
}

/** The release's checksums by file name, once their signature is ours and for this version. */
async function signedDigests(from: UpdateDownload): Promise<Result<ReadonlyMap<string, string>>> {
  const signature = await smallFile(from, SIGNATURE_FILE, MAX_SIGNATURE_BYTES);
  if (!signature.ok) return signature;
  const sums = await smallFile(from, SUMS_FILE, MAX_SUMS_BYTES);
  if (!sums.ok) return sums;
  const decoder = new TextDecoder();
  const verified = verifyMinisign(from.publicKey, sums.value, decoder.decode(signature.value));
  if (!verified.ok) return verified;
  // An old release's signed files served under a newer one's name would pass without this.
  if (signedReleaseOf(verified.value) !== from.version) return err(OTHER_VERSION);
  const parsed = parseSums(decoder.decode(sums.value));
  if (!parsed.ok) return err(BAD_SUMS);
  return ok(new Map(parsed.digests.map(({ path, sha256: digest }) => [path, digest])));
}

/** Downloads one installer into `handle`, hashing it on the way; its SHA-256 in hex. */
async function saveTo(
  handle: FileHandle,
  from: UpdateDownload,
  file: string,
  onChunk: (bytes: number) => void,
): Promise<Result<string>> {
  const hasher = sha256();
  let unwritten = false;
  const fetched = await from.releases.download({
    version: from.version,
    file,
    maxBytes: MAX_INSTALLER_BYTES,
    signal: from.signal,
    async write(chunk) {
      hasher.update(chunk);
      try {
        await handle.writeFile(chunk);
      } catch (cause) {
        unwritten = true;
        throw cause;
      }
      onChunk(chunk.byteLength);
    },
  });
  if (unwritten) return err(NOT_WRITTEN);
  return fetched.ok ? ok(hasher.digest().toHex()) : fetched;
}

async function download(from: UpdateDownload): Promise<Result<ReadyUpdate>> {
  const digests = await signedDigests(from);
  if (!digests.ok) return digests;
  const dir = updatesDir(from.dataRoot);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let received = 0;
  const files: string[] = [];
  for (const file of updateFiles(from.installed, from.version)) {
    const expected = digests.value.get(file);
    if (expected === undefined) return err(NOT_LISTED);
    const path = join(dir, file);
    const handle = await open(path, "wx", 0o600);
    try {
      const saved = await saveTo(handle, from, file, (bytes) => {
        received += bytes;
        from.onBytes?.(received);
      });
      if (!saved.ok) return saved;
      if (saved.value !== expected) return err(CHANGED);
    } finally {
      await handle.close();
    }
    files.push(path);
  }
  const choices = join(dir, CHOICES_FILE);
  await writeFile(choices, DESKTOP_CHOICES_XML, { mode: 0o600 });
  return ok({ version: from.version, installed: from.installed, files, choices });
}

/**
 * Downloads and verifies the installer that updates `installed` (decision 0014): the signature
 * over the release's checksums is checked first, against the key built into this binary, then
 * the installer against its checksum. Anything that does not match is deleted, never run.
 */
export async function downloadUpdate(from: UpdateDownload): Promise<Result<ReadyUpdate>> {
  await clearUpdates(from.dataRoot);
  const settled = await fromPromise(download(from), () => NOT_WRITTEN);
  const result = settled.ok ? settled.value : settled;
  if (!result.ok) await clearUpdates(from.dataRoot);
  return result;
}
