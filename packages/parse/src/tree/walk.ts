import {
  type EntryStatus,
  entryPlaceholder,
  err,
  type MediaType,
  ok,
  type ParsedEntry,
  type ParsedSegment,
  type Result,
} from "@aa/core";
import { endsOneFileOnly, PARSE_ERRORS } from "#src/errors.ts";
import type { LeafContext, LeafParser } from "#src/leaf.ts";
import { MEDIA, OCR_MEDIA_TYPES, ZIP_FAMILY } from "#src/media-types.ts";
import { hasZipMagic, type ResolvedType, resolveMediaType } from "#src/sniff.ts";
import type { ExpansionBudget } from "#src/tree/budget.ts";
import type { ChildFile, ContainerContext, ContainerParser } from "#src/tree/context.ts";
import { isSafeEntryName } from "#src/tree/entry-name.ts";
import { foreignParts } from "#src/zip/ooxml-parts.ts";
import { verifyZipContainer } from "#src/zip/verify.ts";

/** Everything one parse of one file shares, from the top file down to the deepest entry. */
export interface Walk {
  readonly budget: ExpansionBudget;
  readonly containers: ReadonlyMap<MediaType, ContainerParser>;
  readonly leaves: ReadonlyMap<MediaType, LeafParser>;
  /** Handed to every leaf parser, the same for the whole tree. */
  readonly leafContext: LeafContext;
}

/** One file after parsing: its type, its status, its own text and every file inside it. */
export interface ParsedFile extends ResolvedType {
  readonly status: Extract<EntryStatus, "parsed" | "unsupported" | "needs_ocr">;
  readonly segments: ParsedSegment[];
  readonly entries: ParsedEntry[];
}

/** Runs a parser step; a throw is an unreadable file, never an escape. */
async function guarded<T>(step: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await step();
  } catch {
    return err(PARSE_ERRORS.unreadable);
  }
}

/** True if the walk can open or parse files of this type. */
export const canParse = (walk: Walk) => (mediaType: MediaType) =>
  walk.containers.has(mediaType) || walk.leaves.has(mediaType);

/**
 * Runs a leaf parser. A zip-based document, by its type or by a zip signature at its start, so a
 * zip-based leaf missing from `ZIP_FAMILY` is still held to it, first passes the zip checks
 * against the budget; its local records the directory does not list and its entries outside the
 * package folders are recorded unread through `ctx`, and the leaf is given only the canonical
 * copy the checks rebuilt, never the bytes it came in.
 */
async function parseLeaf(
  leaf: LeafParser,
  bytes: Uint8Array,
  walk: Walk,
  ctx: ContainerContext,
): Promise<Result<Pick<ParsedFile, "status" | "segments">>> {
  let input = bytes;
  if (ZIP_FAMILY.has(leaf.mediaType) || hasZipMagic(bytes)) {
    const verified = verifyZipContainer(bytes, walk.budget);
    if (!verified.ok) return verified;
    const { entries, unlisted } = verified.value;
    const unread = [
      ...unlisted.map((name) => [name, "refused"] as const),
      ...foreignParts(leaf.mediaType, entries).map((name) => [name, "unsupported"] as const),
    ];
    for (const [name, status] of unread) {
      const recorded = ctx.recordUnread(name, status);
      if (!recorded.ok) return recorded;
    }
    input = verified.value.bytes;
  }
  const output = await leaf.parse(input, walk.leafContext);
  if (!output.ok) return output;
  // A leaf that read nothing because only OCR could (a PDF of scans, #274) says so.
  const status = output.value.status === "needs_ocr" ? "needs_ocr" : "parsed";
  return ok({ status, segments: output.value.segments });
}

/**
 * Parses one file whose type is already resolved, at `path` inside the top file. A file no
 * parser reads is `unsupported`, or `needs_ocr` for an image when no OCR leaf is registered
 * (no OCR pack). A container
 * deeper than the nesting limit is a broken limit: the whole parse ends rather than skip it. A
 * zip-based document (DOCX, XLSX, PPTX) reaches its leaf parser only after every entry in it has
 * passed the zip walker's own checks, at any depth, and then only as the canonical copy; one with
 * entries outside its package folders holds files like a container, so at the nesting limit it
 * is a broken limit too.
 */
export async function parseResolved(
  bytes: Uint8Array,
  resolved: ResolvedType,
  walk: Walk,
  path: readonly string[],
): Promise<Result<ParsedFile>> {
  const container = walk.containers.get(resolved.mediaType);
  const leaf = walk.leaves.get(resolved.mediaType);
  if (container === undefined && leaf === undefined) {
    const status = OCR_MEDIA_TYPES.has(resolved.mediaType) ? "needs_ocr" : "unsupported";
    return ok({ ...resolved, status, segments: [], entries: [] });
  }
  const atDepthLimit = path.length >= walk.budget.limits.maxNestingDepth;
  if (container !== undefined && atDepthLimit) return err(PARSE_ERRORS.limit);
  const entries: ParsedEntry[] = [];
  const ctx = containerContext(walk, path, entries);
  const read = await guarded(async (): Promise<Result<Pick<ParsedFile, "status" | "segments">>> => {
    if (container === undefined) {
      return parseLeaf(leaf as LeafParser, bytes, walk, atDepthLimit ? depthLimited(ctx) : ctx);
    }
    const segments = await container(bytes, ctx);
    return segments.ok ? ok({ status: "parsed", segments: segments.value }) : segments;
  });
  if (!read.ok) return read;
  return ok({ ...resolved, ...read.value, entries });
}

/** `ctx` for a document at the nesting limit, where recording a file inside breaks the limit. */
const depthLimited = (ctx: ContainerContext): ContainerContext => ({
  ...ctx,
  recordUnread: () => err(PARSE_ERRORS.limit),
});

/** The context a container at `path` works through; what it records goes into `entries`. */
function containerContext(
  walk: Walk,
  path: readonly string[],
  entries: ParsedEntry[],
): ContainerContext {
  let ordinal = 0;
  /** Where the next file goes: under its name, or under `entry-N` if the name is withheld. */
  const place = (name: string | undefined) => {
    ordinal += 1;
    if (isSafeEntryName(name)) return { path: [...path, name] };
    return { path: [...path, entryPlaceholder(ordinal)], nameWithheld: true as const };
  };

  const recordUnread: ContainerContext["recordUnread"] = (name, status) => {
    if (!walk.budget.takeEntry()) return err(PARSE_ERRORS.limit);
    entries.push({ ...place(name), status, mediaType: MEDIA.unknown, segments: [] });
    return ok(undefined);
  };

  const addChild = async (child: ChildFile): Promise<Result<void>> => {
    if (child.bytes.byteLength > walk.budget.limits.maxFileBytes || !walk.budget.takeEntry()) {
      return err(PARSE_ERRORS.limit);
    }
    const placed = place(child.name);
    const resolved = resolveMediaType(child.bytes, child.declaredMediaType, canParse(walk));
    const parsed = await parseResolved(child.bytes, resolved, walk, placed.path);
    const base = { ...placed, ...resolved, sizeBytes: child.bytes.byteLength };
    if (!parsed.ok) {
      if (parsed.error.code === PARSE_ERRORS.limit.code && !endsOneFileOnly(parsed.error)) {
        return parsed;
      }
      entries.push({ ...base, status: "failed", segments: [] });
      return ok(undefined);
    }
    entries.push({ ...base, status: parsed.value.status, segments: parsed.value.segments });
    entries.push(...parsed.value.entries);
    return ok(undefined);
  };

  return { budget: walk.budget, addChild, recordUnread };
}
