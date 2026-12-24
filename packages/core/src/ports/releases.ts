import type { Result } from "#src/result.ts";
import type { ReleaseNotes } from "#src/schemas/update.ts";

/** One published release: its notes, made safe for a terminal, and its files with their sizes in bytes. */
export interface PublishedRelease extends ReleaseNotes {
  readonly files: ReadonlyMap<string, number>;
}

export interface ReleaseDownload {
  readonly version: string;
  readonly file: string;
  /** A longer file is cut off and refused. */
  readonly maxBytes: number;
  readonly signal?: AbortSignal | undefined;
  /** Takes each piece in order; the next is read once it settles. */
  readonly write: (chunk: Uint8Array) => void | Promise<void>;
}

/**
 * The project's published releases (decision 0014). `@aa/llm`, the one package with network
 * access, implements it; nothing asks it unless the user did.
 */
export interface ReleaseSource {
  /**
   * The newest releases, newest version first; drafts and pre-releases are left out. An error when
   * those fill the whole list, since a finished release may lie beyond it.
   */
  list(signal?: AbortSignal): Promise<Result<readonly PublishedRelease[]>>;
  download(download: ReleaseDownload): Promise<Result<void>>;
}
